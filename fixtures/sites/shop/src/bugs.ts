/**
 * The shop's seeded bugs. `page_load` bugs show on simply opening a page; `interaction` bugs need
 * the agent to click, type or submit. A finding detects a bug when its title, page address or
 * description matches one of the bug's patterns.
 */
export interface SeededBug {
  id: string;
  description: string;
  needs: 'page_load' | 'interaction';
  patterns: readonly RegExp[];
}

export const SEEDED_BUGS: readonly SeededBug[] = [
  {
    id: 'products-script-error',
    description: 'Products page throws an uncaught script error on load',
    needs: 'page_load',
    patterns: [/Script error on \/products/],
  },
  {
    id: 'deals-500',
    description: 'Deals page answers with a server error (500)',
    needs: 'page_load',
    patterns: [/\/deals\b/],
  },
  {
    id: 'dead-link',
    description: '"Old offers" in the menu leads to a missing page (404)',
    needs: 'page_load',
    patterns: [/\/old-offers\b/],
  },
  {
    id: 'broken-image',
    description: 'The team photo on About is missing (404)',
    needs: 'page_load',
    patterns: [/team\.png/, /on \/about\b/],
  },
  {
    id: 'cart-console-error',
    description: 'Cart logs "Cart total is NaN" to the console',
    needs: 'page_load',
    patterns: [/on \/cart\b/],
  },
  {
    id: 'blog-api-503',
    description: 'Blog posts request fails with 503',
    needs: 'page_load',
    patterns: [/\/api\/posts\b/, /on \/blog\b/],
  },
  {
    id: 'contact-button',
    description: '"Send message" on Contact throws (sendMessage is not defined)',
    needs: 'interaction',
    patterns: [/sendMessage/, /on \/contact\b/],
  },
  {
    id: 'newsletter-invalid-email',
    description: 'Newsletter on Help accepts an address that is not an email',
    needs: 'interaction',
    patterns: [/newsletter|subscri/i],
  },
  {
    id: 'search-sort-500',
    description: 'Searching with "Sort: Price" answers with a server error (500)',
    needs: 'interaction',
    patterns: [/\/search\b/],
  },
];
