import { describe, expect, it } from 'vitest';
import { classifyAction, type ActionDescription } from './classifier.js';
import { findKeyword, normalizeText } from './keywords.js';

const click = (role: string, name: string, extra: Partial<ActionDescription> = {}) =>
  classifyAction({ capability: 'browser.click', element: { role, name }, ...extra });

describe('normalizeText', () => {
  it('folds case, accents and punctuation', () => {
    expect(normalizeText('  LÖSCHEN! ')).toBe('loschen');
    expect(normalizeText('Añadir al carrito')).toBe('anadir al carrito');
    expect(normalizeText("Procedi all'acquisto")).toBe('procedi all acquisto');
    expect(normalizeText('İptal')).toBe('iptal');
  });

  it('matches whole words only in spaced scripts', () => {
    expect(findKeyword('Pay now', 'payment')).toBe('pay');
    expect(findKeyword('Payroll report', 'payment')).toBeUndefined();
    expect(findKeyword('Display settings', 'payment')).toBeUndefined();
    expect(findKeyword('Undelete', 'destructive')).toBeUndefined();
  });

  it('matches anywhere in scripts written without spaces', () => {
    expect(findKeyword('このアイテムを削除する', 'destructive')).toBe('削除');
    expect(findKeyword('确认删除该商品', 'destructive')).toBe('删除');
  });
});

describe('destructive words in many languages', () => {
  const destructive: [string, string][] = [
    ['English', 'Delete account'],
    ['English', 'Remove'],
    ['English', 'Cancel order'],
    ['Spanish', 'Eliminar'],
    ['Spanish', 'Cancelar pedido'],
    ['French', 'Supprimer le compte'],
    ['French', 'Annuler la commande'],
    ['German', 'Löschen'],
    ['German', 'Konto schließen'],
    ['German', 'Bestellung stornieren'],
    ['Italian', 'Elimina'],
    ['Portuguese', 'Excluir conta'],
    ['Dutch', 'Verwijderen'],
    ['Turkish', 'Siparişi iptal et'],
    ['Polish', 'Usuń'],
    ['Russian', 'Удалить'],
    ['Arabic', 'حذف الحساب'],
    ['Arabic', 'إزالة'],
    ['Urdu', 'حذف کریں'],
    ['Hindi', 'हटाएं'],
    ['Chinese', '删除'],
    ['Japanese', 'アカウントを削除'],
    ['Korean', '삭제'],
  ];

  it.each(destructive)('%s: "%s" is destructive', (_language, name) => {
    const result = click('button', name);
    expect(result.risk).toBe('destructive');
    expect(result.payment).toBe(false);
  });

  const payment: [string, string][] = [
    ['English', 'Place order'],
    ['English', 'Pay now'],
    ['English', 'Buy it now'],
    ['Spanish', 'Finalizar compra'],
    ['French', 'Passer la commande'],
    ['German', 'Zahlungspflichtig bestellen'],
    ['Italian', 'Acquista ora'],
    ['Portuguese', 'Comprar agora'],
    ['Dutch', 'Afrekenen'],
    ['Turkish', 'Satın al'],
    ['Russian', 'Оформить заказ'],
    ['Arabic', 'ادفع الآن'],
    ['Urdu', 'ابھی خریدیں'],
    ['Hindi', 'अभी खरीदें'],
    ['Chinese', '提交订单'],
    ['Japanese', '注文を確定する'],
    ['Korean', '결제하기'],
  ];

  it.each(payment)('%s: "%s" is a payment and destructive', (_language, name) => {
    const result = click('button', name);
    expect(result).toMatchObject({ risk: 'destructive', payment: true });
  });
});

describe('other risk classes', () => {
  it('treats reading and looking as safe', () => {
    for (const capability of ['browser.pageModel', 'browser.screenshot', 'browser.hover']) {
      expect(classifyAction({ capability, element: { role: 'button', name: 'Delete' } }).risk).toBe(
        'safe',
      );
    }
    expect(click('button', 'Open menu').risk).toBe('safe');
    expect(click('link', 'About us').risk).toBe('safe');
    expect(
      classifyAction({ capability: 'browser.fill', element: { role: 'searchbox', name: 'Search' } })
        .risk,
    ).toBe('safe');
  });

  it('recognises state-changing and sensitive words', () => {
    expect(click('button', 'Add to cart').risk).toBe('state_changing');
    expect(click('button', 'In den Warenkorb').risk).toBe('state_changing');
    expect(click('button', 'Save changes').risk).toBe('state_changing');
    expect(click('button', 'Send message').risk).toBe('sensitive');
    expect(click('button', 'Publier').risk).toBe('sensitive');
    expect(click('button', '送信').risk).toBe('sensitive');
  });

  it('uses the highest signal', () => {
    // "Save" alone is state-changing; inside a delete dialog the OK button is destructive.
    expect(
      classifyAction({
        capability: 'browser.click',
        element: { role: 'button', name: 'OK', context: 'Delete this item?' },
      }).risk,
    ).toBe('destructive');
    expect(click('button', 'Save and send').risk).toBe('sensitive');
  });

  it('treats links by where they go, not every word on them', () => {
    expect(click('link', 'Products you may like').risk).toBe('safe');
    expect(click('link', 'Delete my data').risk).toBe('destructive');
    const checkout = click('link', 'Checkout');
    expect(checkout).toMatchObject({ risk: 'state_changing', payment: false });
    expect(
      classifyAction({
        capability: 'browser.click',
        element: { role: 'link', name: 'Item', href: '/account/delete?id=4' },
        pageUrl: 'https://shop.example.com/account',
      }).risk,
    ).toBe('destructive');
  });

  it('classifies logins, secrets and uploads as sensitive', () => {
    expect(
      classifyAction({
        capability: 'browser.fill',
        element: { role: 'textbox', name: 'Email' },
        usesSecret: true,
      }).risk,
    ).toBe('sensitive');
    expect(
      classifyAction({ capability: 'browser.fill', element: { role: 'textbox', name: 'Passwort' } })
        .risk,
    ).toBe('sensitive');
    expect(
      classifyAction({
        capability: 'browser.click',
        element: { role: 'button', name: 'Choose', inputType: 'file' },
      }).risk,
    ).toBe('sensitive');
  });

  it('never puts typed values in its reasons', () => {
    const result = classifyAction({
      capability: 'browser.fill',
      element: { role: 'textbox', name: 'Password' },
      usesSecret: true,
    });
    expect(result.reasons.join(' ')).not.toMatch(/secret:/);
  });

  it('treats Enter in a form field as a possible submit', () => {
    expect(
      classifyAction({
        capability: 'browser.press',
        key: 'Enter',
        element: { role: 'textbox', name: 'Email' },
      }).risk,
    ).toBe('state_changing');
    expect(
      classifyAction({
        capability: 'browser.press',
        key: 'Enter',
        element: { role: 'searchbox', name: 'Search' },
      }).risk,
    ).toBe('safe');
    expect(
      classifyAction({
        capability: 'browser.press',
        key: 'Enter',
        element: { role: 'button', name: 'Delete' },
      }).risk,
    ).toBe('destructive');
    expect(
      classifyAction({ capability: 'browser.press', key: 'Escape', element: { role: 'textbox' } })
        .risk,
    ).toBe('safe');
  });
});

describe('HTTP method and address rules', () => {
  it('uses the request method', () => {
    const req = (method: string, url = 'https://shop.example.com/api/items/4') =>
      classifyAction({
        capability: 'browser.click',
        element: { role: 'button' },
        request: { method, url },
      });
    expect(req('GET').risk).toBe('safe');
    expect(req('POST').risk).toBe('state_changing');
    expect(req('patch').risk).toBe('state_changing');
    expect(req('DELETE').risk).toBe('destructive');
    expect(req('POST', 'https://shop.example.com/checkout/submit')).toMatchObject({
      risk: 'destructive',
      payment: true,
    });
  });

  it('uses where a form is sent', () => {
    const form = (formAction: string, formMethod: string) =>
      classifyAction({
        capability: 'browser.click',
        element: { role: 'button', name: 'Go', formAction, formMethod },
        pageUrl: 'https://shop.example.com/',
      });
    expect(form('/search', 'get').risk).toBe('safe');
    expect(form('/contact', 'post').risk).toBe('state_changing');
    expect(form('/payments/confirm', 'post').payment).toBe(true);
    expect(form('/cart/remove-item', 'post').risk).toBe('destructive');
  });

  it('marks opening a checkout page as state-changing, not as paying', () => {
    const nav = classifyAction({
      capability: 'browser.navigate',
      url: 'https://shop.example.com/checkout',
    });
    expect(nav).toMatchObject({ risk: 'state_changing', payment: false });
    expect(
      classifyAction({
        capability: 'browser.navigate',
        url: 'https://shop.example.com/blog/how-to-delete-old-files',
      }).risk,
    ).toBe('safe');
  });

  it('knows Shopify and WooCommerce addresses', () => {
    expect(
      classifyAction({
        capability: 'browser.navigate',
        url: 'https://shop.example.com/cart/add?id=1',
        platformProfile: 'shopify',
      }).risk,
    ).toBe('state_changing');
    expect(
      classifyAction({
        capability: 'browser.click',
        element: { role: 'button' },
        request: { method: 'POST', url: 'https://shop.example.com/checkouts/c/abc123' },
        platformProfile: 'shopify',
      }).payment,
    ).toBe(true);
    expect(
      classifyAction({
        capability: 'browser.navigate',
        url: 'https://shop.example.com/?add-to-cart=12',
        platformProfile: 'wordpress',
      }).risk,
    ).toBe('state_changing');
    expect(
      classifyAction({
        capability: 'browser.click',
        element: { role: 'button' },
        request: { method: 'POST', url: 'https://shop.example.com/?wc-ajax=checkout' },
        platformProfile: 'wordpress',
      }).payment,
    ).toBe(true);
  });

  it('classifies unknown capabilities by their engine safety class', () => {
    expect(
      classifyAction({ capability: 'scanner.passive', capabilitySafety: 'passive' }).risk,
    ).toBe('safe');
    expect(classifyAction({ capability: 'browser.submit' }).risk).toBe('state_changing');
    expect(classifyAction({ capability: 'data.reset', capabilitySafety: 'destructive' }).risk).toBe(
      'destructive',
    );
  });
});
