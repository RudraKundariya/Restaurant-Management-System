import { formatInr } from '../../lib/menuApi';
import type { MenuCategory, MenuItem } from '../../types/menu';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/Card';
import { DietMark, EditIcon } from '../ui/Icons';

interface ModifiersOverviewTabProps {
  items: MenuItem[];
  categories: MenuCategory[];
  onEditItem: (item: MenuItem) => void;
}

export function ModifiersOverviewTab({ items, categories, onEditItem }: ModifiersOverviewTabProps) {
  const categoryNameById = new Map(categories.map((c) => [c.id, c.name]));

  const rows = items.flatMap((item) =>
    item.modifierGroups.map((group) => ({
      item,
      group,
      categoryName: categoryNameById.get(item.categoryId) ?? 'Uncategorised',
    })),
  );

  if (rows.length === 0) {
    return (
      <Card>
        <CardContent className="py-12 text-center">
          <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
            No modifier groups configured yet
          </p>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            Open any menu item to add customisations such as spice level, extra toppings, or
            add-ons.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {rows.map(({ item, group, categoryName }) => (
        <Card key={group.id}>
          <CardHeader>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>{group.name}</CardTitle>
                <Badge variant={group.minSelect > 0 ? 'solid' : 'outline'}>
                  {group.minSelect > 0 ? 'Required' : 'Optional'}
                </Badge>
                <Badge variant="subtle">
                  {group.minSelect === group.maxSelect
                    ? `Pick ${group.minSelect}`
                    : `Pick ${group.minSelect}–${group.maxSelect}`}
                </Badge>
              </div>
              <CardDescription>
                <span className="inline-flex items-center gap-1.5">
                  <DietMark
                    isVeg={item.isVeg}
                    className="h-3 w-3 text-neutral-700 dark:text-neutral-300"
                  />
                  <span>{item.name}</span>
                  <span>·</span>
                  <span>{categoryName}</span>
                </span>
              </CardDescription>
            </div>
            <Button variant="outline" size="sm" onClick={() => onEditItem(item)}>
              <EditIcon className="h-3.5 w-3.5" />
              Edit item
            </Button>
          </CardHeader>
          <CardContent className="py-3">
            {group.modifiers.length === 0 ? (
              <p className="text-xs text-neutral-500 dark:text-neutral-400">No options added.</p>
            ) : (
              <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {group.modifiers.map((mod) => (
                  <li key={mod.id} className="flex items-center justify-between py-2 text-sm">
                    <span className="text-neutral-900 dark:text-neutral-100">{mod.name}</span>
                    <span className="tabular-nums text-xs text-neutral-500 dark:text-neutral-400">
                      {mod.priceDelta > 0 ? `+${formatInr(mod.priceDelta)}` : 'Included'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
