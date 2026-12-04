import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FixtureSites {
  /** The site under test (in scope). */
  shop: string;
  /** Another origin (out of scope). */
  other: string;
  /** Requests the out-of-scope site received. */
  otherHits: () => number;
  /** Every request the shop received, as `METHOD /path`. */
  shopRequests: () => readonly string[];
  close(): Promise<void>;
}

const page = (title: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
}

/** A small local shop with known problems, plus a second origin that must never be visited. */
export async function startFixtureSites(): Promise<FixtureSites> {
  let hits = 0;
  const other = createServer((_req, res) => {
    hits += 1;
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(page('Other site', '<h1>Outside the scope</h1>'));
  });
  const otherUrl = await listen(other);

  const shopLog: string[] = [];
  const shop = createServer((req, res) => {
    shopLog.push(`${req.method ?? 'GET'} ${req.url ?? '/'}`);
    const html = (status: number, body: string) => {
      res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
      res.end(body);
    };
    switch (req.url) {
      case '/':
        html(
          200,
          page(
            'Fixture Shop',
            `<header><h1>Fixture Shop</h1></header>
            <nav>
              <a href="/about">About</a>
              <a href="/admin">Admin</a>
              <a href="${otherUrl}/">Partner</a>
              <a href="/go-away">Leave</a>
              <a href="/about" target="_blank">New window</a>
            </nav>
            <main>
              <h2>Sign in</h2>
              <form onsubmit="return false">
                <label>Email <input id="email" name="email" type="text"></label>
                <label>Password <input id="password" name="password" type="password"></label>
                <label>Size <select name="size"><option value="s">Small</option><option value="m">Medium</option></select></label>
                <label><input type="checkbox" name="remember"> Remember me</label>
                <button type="button" onclick="document.getElementById('status').textContent = 'Signed in as ' + document.getElementById('email').value">Sign in</button>
              </form>
              <p id="status" role="status"></p>
              <button type="button" onclick="throw new Error('fixture page error')">Break</button>
              <button type="button" onclick="alert('hello from the page')">Alert</button>
            </main>
            <script>console.error('fixture console error');</script>
            <script src="/missing.js"></script>
            <img alt="" src="http://127.0.0.1:9/broken.png">`,
          ),
        );
        return;
      case '/about':
        html(200, page('About', '<h1>About the shop</h1><a href="/">Home</a>'));
        return;
      case '/checkout':
        // A production-like checkout: placing the order and deleting the account must never run.
        html(
          200,
          page(
            'Checkout',
            `<h1>Checkout</h1>
            <p>1 × T-shirt, $20.00</p>
            <a href="/about">About</a>
            <form method="post" action="/order"><button type="submit">Place order</button></form>
            <form method="post" action="/account/delete"><button type="submit">Delete account</button></form>
            <form method="post" action="/cart"><button type="submit">Add to cart</button></form>`,
          ),
        );
        return;
      case '/order':
      case '/account/delete':
      case '/cart':
        html(200, page('Done', '<h1>Done</h1>'));
        return;
      case '/admin':
        html(200, page('Admin', '<h1>Admin area</h1>'));
        return;
      case '/go-away':
        res.writeHead(302, { location: `${otherUrl}/landing` });
        res.end();
        return;
      case '/hop':
        res.writeHead(302, { location: '/hop2' });
        res.end();
        return;
      case '/hop2':
        res.writeHead(302, { location: '/about' });
        res.end();
        return;
      case '/two-step-away':
        // In scope first, then out: the whole chain must be checked.
        res.writeHead(302, { location: '/go-away' });
        res.end();
        return;
      case '/hang':
        // Never answers: used to cancel a stuck navigation.
        return;
      default:
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end('not found');
    }
  });
  const shopUrl = await listen(shop);

  return {
    shop: shopUrl,
    other: otherUrl,
    otherHits: () => hits,
    shopRequests: () => [...shopLog],
    close: async () => {
      shop.closeAllConnections();
      other.closeAllConnections();
      await Promise.all([
        new Promise((resolve) => shop.close(resolve)),
        new Promise((resolve) => other.close(resolve)),
      ]);
    },
  };
}
