import { expect, type Page } from '@playwright/test';

// Nombres visibles de las pestañas, tal como están en index.html.
export type ViewName = 'Código' | 'Procesador' | 'Memoria' | 'Caché' | 'E/S';

export async function openView(page: Page, name: ViewName): Promise<void> {
  const tab = page.getByRole('tab', { name, exact: true });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}
