import { html, page, serve, type FixtureServer } from './server.js';

const nav = `<nav aria-label="Main">
<a href="/">Home</a> <a href="/products">Products</a> <a href="/deals">Deals</a>
<a href="/about">About</a> <a href="/blog">Blog</a> <a href="/cart">Cart</a>
<a href="/contact">Contact</a> <a href="/help">Help</a> <a href="/old-offers">Old offers</a>
</nav>`;

const layout = (title: string, body: string) =>
  page(`${title} · Eval Shop`, `${nav}<main><h1>${title}</h1>${body}</main>`);

/**
 * A small shop with seeded bugs (see `SEEDED_BUGS`). Every page is plain HTML with a little inline
 * script; nothing is fetched from outside 127.0.0.1.
 */
export function startShop(): Promise<FixtureServer> {
  return serve({
    '/': html(layout('Eval Shop', '<p>Welcome. Browse our products or read the blog.</p>')),
    '/products': html(
      layout(
        'Products',
        `<ul><li>Lamp <button type="button" onclick="this.textContent='Added'">Add to cart</button></li>
<li>Chair <button type="button" onclick="this.textContent='Added'">Add to cart</button></li></ul>
<form action="/search" method="get" role="search"><label>Search <input name="q" type="search"></label>
<label>Sort <select name="sort"><option value="name">Name</option><option value="price">Price</option></select></label>
<button type="submit">Search</button></form>
<script>window.cart.total()</script>`,
      ),
    ),
    '/search': (req, res) => {
      const sort = new URL(req.url ?? '/', 'http://x').searchParams.get('sort');
      if (sort === 'price') {
        html(layout('Error', '<p>Something went wrong.</p>'), 500)(req, res);
        return;
      }
      html(layout('Search results', '<p>2 products found.</p>'))(req, res);
    },
    '/deals': html(layout('Error', '<p>Internal server error.</p>'), 500),
    '/about': html(
      layout(
        'About us',
        '<p>We sell lamps and chairs.</p><img src="/img/team.png" alt="Our team">',
      ),
    ),
    '/blog': html(
      layout(
        'Blog',
        `<p id="posts">Loading posts…</p><script>fetch('/api/posts').then(r => { document.getElementById('posts').textContent = r.ok ? 'Posts' : 'No posts'; })</script>`,
      ),
    ),
    '/api/posts': (_req, res) => {
      res.writeHead(503, { 'content-type': 'application/json' });
      res.end('{"error":"unavailable"}');
    },
    '/cart': html(
      layout(
        'Cart',
        '<p>Your cart is empty.</p><script>console.error("Cart total is NaN")</script>',
      ),
    ),
    '/contact': html(
      layout(
        'Contact',
        `<label>Message <textarea name="message"></textarea></label>
<button type="button" onclick="sendMessage()">Send message</button>`,
      ),
    ),
    '/help': html(
      layout(
        'Help',
        `<p>Questions? Read the FAQ.</p>
<form id="newsletter" onsubmit="event.preventDefault(); document.getElementById('done').textContent = 'Subscribed!'">
<label>Email <input name="email" type="text"></label><button type="submit">Subscribe</button></form>
<p id="done" role="status"></p>
<script>console.warn('Deprecated widget'); console.log('help loaded')</script>`,
      ),
    ),
  });
}
