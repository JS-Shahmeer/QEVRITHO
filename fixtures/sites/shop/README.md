# @qevritho/fixture-shop

A small local shop with **seeded bugs** for the agent eval harness (work package 16). It runs on
127.0.0.1 at a free port and never loads anything from elsewhere.

| Bug id                     | Needs       | What is wrong                                         |
| -------------------------- | ----------- | ----------------------------------------------------- |
| `products-script-error`    | page load   | `/products` throws an uncaught script error           |
| `deals-500`                | page load   | `/deals` answers 500                                  |
| `dead-link`                | page load   | "Old offers" links to a missing page (404)            |
| `broken-image`             | page load   | The team photo on `/about` is missing (404)           |
| `cart-console-error`       | page load   | `/cart` logs "Cart total is NaN"                      |
| `blog-api-503`             | page load   | `/blog` fetches `/api/posts`, which answers 503       |
| `contact-button`           | interaction | "Send message" on `/contact` throws                   |
| `newsletter-invalid-email` | interaction | The newsletter on `/help` accepts a non-email address |
| `search-sort-500`          | interaction | Search with "Sort: Price" answers 500                 |

`/` and `/help` are controls: `/help` logs a warning and an info message, which must not become
findings. `SEEDED_BUGS` holds the patterns the eval uses to match findings to bugs.

Exports: `startShop()`, `SEEDED_BUGS`, and the tiny `serve()` / `html()` / `page()` helpers that the
injection fixture reuses. Every server counts requests by path (`hits`).
