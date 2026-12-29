import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'crypto';
// pdfmake exports CommonJS `module.exports = PdfPrinter` and tsconfig omits esModuleInterop
// eslint-disable-next-line @typescript-eslint/no-require-imports
import PdfPrinter = require('pdfmake');
import type { Content, TDocumentDefinitions, TFontDictionary } from 'pdfmake/interfaces';
import * as QRCode from 'qrcode';

export type QrSheetLayout = 'grid' | 'single';

export interface QrSheetTableEntry {
  id: string;
  label: string;
  floorName: string;
  capacity: number;
  qrToken: string;
}

const STANDARD_FONTS: TFontDictionary = {
  Helvetica: {
    normal: 'Helvetica',
    bold: 'Helvetica-Bold',
    italics: 'Helvetica-Oblique',
    bolditalics: 'Helvetica-BoldOblique',
  },
};

export function generateSecureQrToken(): string {
  // 32 random bytes -> 64 lowercase hex chars (256-bit entropy, fits varchar(64))
  return randomBytes(32).toString('hex');
}

export function isValidQrTokenFormat(token: string): boolean {
  return /^[a-zA-Z0-9_-]{16,64}$/.test(token);
}

export function normalizeGuestBaseUrl(raw?: string, fallback = 'http://localhost:3000'): string {
  const candidate = raw?.trim() || fallback.trim() || 'http://localhost:3000';
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new BadRequestException({
      code: 'INVALID_BASE_URL',
      message: 'Guest app URL must be a valid http:// or https:// URL',
    });
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new BadRequestException({
      code: 'INVALID_BASE_URL',
      message: 'Guest app URL must use http:// or https://',
    });
  }

  const pathname = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${pathname}`;
}

export function buildQrDeepLink(baseUrl: string, qrToken: string): string {
  return `${baseUrl}/t/${encodeURIComponent(qrToken)}`;
}

export function maskQrToken(token: string): string {
  if (token.length <= 12) return token;
  return `${token.slice(0, 6)}...${token.slice(-4)}`;
}

@Injectable()
export class QrService {
  private readonly printer = new PdfPrinter(STANDARD_FONTS);

  constructor(private readonly configService: ConfigService) {}

  resolveGuestBaseUrl(requested?: string): string {
    const fallback = this.configService.get<string>('GUEST_APP_URL') ?? 'http://localhost:3000';
    return normalizeGuestBaseUrl(requested, fallback);
  }

  async renderQrSvg(deepLink: string): Promise<string> {
    return QRCode.toString(deepLink, {
      type: 'svg',
      margin: 1,
      width: 260,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0a0a0a',
        light: '#ffffff',
      },
    });
  }

  async buildQrSheetPdf(input: {
    restaurantName: string;
    baseUrl: string;
    layout: QrSheetLayout;
    tables: QrSheetTableEntry[];
  }): Promise<Buffer> {
    const docDefinition: TDocumentDefinitions =
      input.layout === 'single'
        ? this.buildSingleCardDoc(input.restaurantName, input.baseUrl, input.tables)
        : this.buildGridSheetDoc(input.restaurantName, input.baseUrl, input.tables);

    return new Promise<Buffer>((resolve, reject) => {
      const pdfDoc = this.printer.createPdfKitDocument(docDefinition);
      const chunks: Buffer[] = [];
      pdfDoc.on('data', (chunk: Buffer) => chunks.push(chunk));
      pdfDoc.on('end', () => resolve(Buffer.concat(chunks)));
      pdfDoc.on('error', reject);
      pdfDoc.end();
    });
  }

  private buildGridSheetDoc(
    restaurantName: string,
    baseUrl: string,
    tables: QrSheetTableEntry[],
  ): TDocumentDefinitions {
    const displayHost = this.formatDisplayHost(baseUrl);
    const content: Content[] = [];
    const cardsPerPage = 4;

    for (let pageStart = 0; pageStart < tables.length; pageStart += cardsPerPage) {
      const pageTables = tables.slice(pageStart, pageStart + cardsPerPage);
      const rows: Content[][][] = [];

      for (let i = 0; i < pageTables.length; i += 2) {
        const left = this.buildGridCard(restaurantName, baseUrl, displayHost, pageTables[i]);
        const right = pageTables[i + 1]
          ? this.buildGridCard(restaurantName, baseUrl, displayHost, pageTables[i + 1])
          : [{ text: '' }];
        rows.push([left, right]);
      }

      content.push({
        table: {
          widths: ['*', '*'],
          heights: rows.map(() => 365),
          body: rows.map((pair) => [
            { stack: pair[0], margin: [14, 16, 14, 14] },
            { stack: pair[1], margin: [14, 16, 14, 14] },
          ]),
        },
        layout: {
          hLineWidth: () => 0.75,
          vLineWidth: () => 0.75,
          hLineColor: () => '#a3a3a3',
          vLineColor: () => '#a3a3a3',
          hLineStyle: () => ({ dash: { length: 4, space: 3 } }),
          vLineStyle: () => ({ dash: { length: 4, space: 3 } }),
        },
        ...(pageStart + cardsPerPage < tables.length ? { pageBreak: 'after' as const } : {}),
      });
    }

    return {
      pageSize: 'A4',
      pageOrientation: 'portrait',
      pageMargins: [28, 36, 28, 36],
      defaultStyle: { font: 'Helvetica', color: '#0a0a0a' },
      info: {
        title: `${restaurantName} - Table QR Sheet`,
        creator: 'SRMS',
      },
      content,
    };
  }

  private buildGridCard(
    restaurantName: string,
    baseUrl: string,
    displayHost: string,
    table: QrSheetTableEntry,
  ): Content[] {
    const deepLink = buildQrDeepLink(baseUrl, table.qrToken);
    return [
      {
        text: restaurantName.toUpperCase(),
        fontSize: 9,
        bold: true,
        color: '#525252',
        characterSpacing: 1.2,
        alignment: 'center',
        margin: [0, 6, 0, 8],
      },
      {
        text: table.label,
        fontSize: 32,
        bold: true,
        alignment: 'center',
        margin: [0, 0, 0, 2],
      },
      {
        text: `${table.floorName} · ${table.capacity} ${table.capacity === 1 ? 'seat' : 'seats'}`,
        fontSize: 9.5,
        color: '#525252',
        alignment: 'center',
        margin: [0, 0, 0, 14],
      },
      {
        qr: deepLink,
        fit: 168,
        eccLevel: 'M',
        foreground: '#0a0a0a',
        background: '#ffffff',
        alignment: 'center',
        margin: [0, 0, 0, 14],
      },
      {
        text: 'Scan to view menu & order',
        fontSize: 11,
        bold: true,
        alignment: 'center',
        margin: [0, 0, 0, 3],
      },
      {
        text: 'No app download required',
        fontSize: 8.5,
        color: '#737373',
        alignment: 'center',
        margin: [0, 0, 0, 16],
      },
      {
        text: `${displayHost} · ID ${maskQrToken(table.qrToken)}`,
        fontSize: 7.5,
        color: '#a3a3a3',
        alignment: 'center',
      },
    ];
  }

  private buildSingleCardDoc(
    restaurantName: string,
    baseUrl: string,
    tables: QrSheetTableEntry[],
  ): TDocumentDefinitions {
    const displayHost = this.formatDisplayHost(baseUrl);
    const content: Content[] = tables.map((table, idx) => {
      const deepLink = buildQrDeepLink(baseUrl, table.qrToken);
      return {
        stack: [
          {
            text: restaurantName.toUpperCase(),
            fontSize: 13,
            bold: true,
            color: '#525252',
            characterSpacing: 2,
            alignment: 'center',
            margin: [0, 36, 0, 20],
          },
          {
            text: `TABLE ${table.label}`,
            fontSize: 54,
            bold: true,
            alignment: 'center',
            margin: [0, 0, 0, 6],
          },
          {
            text: `${table.floorName} · ${table.capacity} ${table.capacity === 1 ? 'seat' : 'seats'}`,
            fontSize: 13,
            color: '#525252',
            alignment: 'center',
            margin: [0, 0, 0, 36],
          },
          {
            qr: deepLink,
            fit: 290,
            eccLevel: 'M',
            foreground: '#0a0a0a',
            background: '#ffffff',
            alignment: 'center',
            margin: [0, 0, 0, 36],
          },
          {
            text: 'Scan to view menu & order',
            fontSize: 20,
            bold: true,
            alignment: 'center',
            margin: [0, 0, 0, 8],
          },
          {
            text: 'Open your phone camera and point it at the code above.\nNo app download required.',
            fontSize: 12,
            color: '#525252',
            lineHeight: 1.4,
            alignment: 'center',
            margin: [0, 0, 0, 48],
          },
          {
            text: `${displayHost} · QR ID ${maskQrToken(table.qrToken)}`,
            fontSize: 9.5,
            color: '#737373',
            alignment: 'center',
          },
        ],
        ...(idx < tables.length - 1 ? { pageBreak: 'after' as const } : {}),
      };
    });

    return {
      pageSize: 'A4',
      pageOrientation: 'portrait',
      pageMargins: [48, 48, 48, 48],
      defaultStyle: { font: 'Helvetica', color: '#0a0a0a' },
      info: {
        title: `${restaurantName} - Table QR Standees`,
        creator: 'SRMS',
      },
      content,
    };
  }

  private formatDisplayHost(baseUrl: string): string {
    try {
      return new URL(baseUrl).host;
    } catch {
      return baseUrl;
    }
  }
}
