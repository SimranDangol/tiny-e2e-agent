export interface Product {
  name: string;
  price: string;
  priceInCents: number;
  icon: string;
  stock: 'In stock' | 'Out of stock';
  category: string;
}

export const products: Product[] = [
  { name: 'Canvas Daypack', price: '$68', priceInCents: 6800, icon: '🎒', stock: 'In stock', category: 'Bags' },
  { name: 'Field Notebook', price: '$18', priceInCents: 1800, icon: '📓', stock: 'In stock', category: 'Desk' },
  { name: 'Insulated Bottle', price: '$32', priceInCents: 3200, icon: '🫙', stock: 'Out of stock', category: 'Travel' },
  { name: 'Wool Camp Blanket', price: '$84', priceInCents: 8400, icon: '🧺', stock: 'In stock', category: 'Outdoor' }
];

export function filterProducts(query: string): Product[] {
  const normalizedQuery = query.trim().toLowerCase();
  return products.filter((product) =>
    `${product.name} ${product.category}`.toLowerCase().includes(normalizedQuery)
  );
}
