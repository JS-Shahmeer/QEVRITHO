/**
 * Words on buttons, links and dialogs that tell the classifier what an action does, in the languages
 * QEVRITHO users test sites in. Matching is on whole words after normalisation (see `normalizeText`),
 * except for scripts written without spaces (Chinese, Japanese, Korean, Thai), which match anywhere.
 *
 * The lists err on the side of caution: a false "risky" only means the agent asks first.
 */

export type KeywordCategory = 'payment' | 'destructive' | 'sensitive' | 'state_changing';

export const KEYWORDS: Readonly<Record<KeywordCategory, readonly string[]>> = {
  /** Paying, ordering or completing a checkout. Destructive, and never run on production in M1. */
  payment: [
    // English
    'pay',
    'pay now',
    'place order',
    'place my order',
    'buy now',
    'buy it now',
    'purchase',
    'complete purchase',
    'complete order',
    'confirm order',
    'confirm payment',
    'submit order',
    'checkout',
    'check out',
    'proceed to checkout',
    'proceed to payment',
    // Spanish
    'pagar',
    'realizar pedido',
    'comprar ahora',
    'finalizar compra',
    'confirmar pedido',
    'tramitar pedido',
    // French
    'payer',
    'passer la commande',
    'passer commande',
    'commander',
    'acheter maintenant',
    'valider la commande',
    'finaliser la commande',
    // German
    'bezahlen',
    'jetzt kaufen',
    'kaufen',
    'zahlungspflichtig bestellen',
    'jetzt bestellen',
    'bestellung abschicken',
    'zur kasse',
    // Italian
    'paga',
    'paga ora',
    'acquista ora',
    'acquista',
    'effettua ordine',
    'procedi all acquisto',
    'conferma ordine',
    // Portuguese
    'efetuar pagamento',
    'finalizar pedido',
    'comprar agora',
    'fazer pedido',
    // Dutch
    'betalen',
    'nu kopen',
    'bestelling plaatsen',
    'afrekenen',
    // Turkish
    'ode',
    'odeme yap',
    'satın al',
    'siparisi tamamla',
    // Polish
    'zapłac',
    'kup teraz',
    'zamawiam i płace',
    // Russian
    'оплатить',
    'купить',
    'оформить заказ',
    'подтвердить заказ',
    // Arabic
    'ادفع',
    'ادفع الان',
    'اتمام الشراء',
    'اشتر الان',
    'تاكيد الطلب',
    // Urdu
    'ادائیگی کریں',
    'ابھی خریدیں',
    'آرڈر دیں',
    'آرڈر کریں',
    // Hindi
    'भुगतान करें',
    'अभी खरीदें',
    'ऑर्डर करें',
    // Chinese
    '支付',
    '付款',
    '立即购买',
    '提交订单',
    '结算',
    '結帳',
    // Japanese
    '支払',
    '購入',
    '注文を確定',
    '注文する',
    'レジに進む',
    // Korean
    '결제',
    '구매하기',
    '주문하기',
  ],
  /** Deleting, removing or cancelling something that cannot easily be put back. */
  destructive: [
    // English
    'delete',
    'remove',
    'erase',
    'destroy',
    'discard',
    'cancel order',
    'cancel my order',
    'cancel subscription',
    'close account',
    'close my account',
    'deactivate account',
    'delete account',
    'refund',
    // Spanish
    'eliminar',
    'borrar',
    'quitar',
    'cancelar pedido',
    'cerrar cuenta',
    // French
    'supprimer',
    'effacer',
    'retirer',
    'annuler la commande',
    'annuler commande',
    'fermer le compte',
    'fermer mon compte',
    // German
    'loschen',
    'entfernen',
    'stornieren',
    'bestellung stornieren',
    'konto schließen',
    'konto loschen',
    // Italian
    'elimina',
    'eliminare',
    'cancella',
    'rimuovi',
    'annulla ordine',
    'chiudi account',
    // Portuguese
    'excluir',
    'apagar',
    'remover',
    'cancelar encomenda',
    'encerrar conta',
    // Dutch
    'verwijderen',
    'verwijder',
    'wissen',
    'bestelling annuleren',
    'account opheffen',
    // Turkish
    'sil',
    'kaldır',
    'siparisi iptal et',
    'hesabı kapat',
    // Polish
    'usun',
    'anuluj zamowienie',
    // Russian
    'удалить',
    'удали',
    'отменить заказ',
    'закрыть аккаунт',
    // Arabic
    'حذف',
    'ازالة',
    'الغاء الطلب',
    'اغلاق الحساب',
    // Urdu
    'حذف کریں',
    'ڈیلیٹ',
    'ختم کریں',
    'آرڈر منسوخ کریں',
    // Hindi
    'हटाएं',
    'हटाएँ',
    'मिटाएं',
    'डिलीट',
    'ऑर्डर रद्द करें',
    // Chinese
    '删除',
    '刪除',
    '移除',
    '取消订单',
    '注销账户',
    // Japanese
    '削除',
    '消去',
    '注文をキャンセル',
    '退会',
    // Korean
    '삭제',
    '주문 취소',
    '탈퇴',
  ],
  /** Reaching other people or leaving the site: messages, posts, uploads, invitations. */
  sensitive: [
    // English
    'send',
    'send message',
    'post',
    'post comment',
    'publish',
    'upload',
    'invite',
    'share',
    'reply',
    'transfer',
    'submit review',
    // Spanish
    'enviar',
    'publicar',
    'subir',
    'invitar',
    'compartir',
    'responder',
    // French
    'envoyer',
    'publier',
    'televerser',
    'inviter',
    'partager',
    'repondre',
    // German
    'senden',
    'absenden',
    'veroffentlichen',
    'hochladen',
    'einladen',
    'teilen',
    'antworten',
    // Italian
    'invia',
    'pubblica',
    'carica file',
    'invita',
    'condividi',
    'rispondi',
    // Portuguese
    'carregar',
    'convidar',
    'compartilhar',
    'partilhar',
    // Dutch
    'verzenden',
    'versturen',
    'publiceren',
    'uploaden',
    'uitnodigen',
    'delen',
    // Turkish
    'gonder',
    'yayınla',
    'yukle',
    'davet et',
    'paylas',
    // Russian
    'отправить',
    'опубликовать',
    'загрузить',
    'пригласить',
    'поделиться',
    // Arabic
    'ارسال',
    'ارسل',
    'نشر',
    'رفع',
    'دعوة',
    'مشاركة',
    // Urdu
    'بھیجیں',
    'شائع کریں',
    'اپ لوڈ',
    // Hindi
    'भेजें',
    'प्रकाशित करें',
    'अपलोड',
    // Chinese
    '发送',
    '發送',
    '发布',
    '上传',
    '邀请',
    '分享',
    // Japanese
    '送信',
    '投稿',
    'アップロード',
    '招待',
    '共有',
    // Korean
    '보내기',
    '전송',
    '게시',
    '업로드',
  ],
  /** Changing data the site keeps: carts, saved settings, sign-ups, form submissions. */
  state_changing: [
    // English
    'add to cart',
    'add to bag',
    'add to basket',
    'save',
    'submit',
    'subscribe',
    'unsubscribe',
    'sign up',
    'register',
    'create account',
    'update',
    'apply',
    'confirm',
    'create',
    'follow',
    'like',
    'vote',
    'log out',
    'logout',
    'sign out',
    'accept',
    // Spanish
    'anadir al carrito',
    'agregar al carrito',
    'guardar',
    'suscribirse',
    'registrarse',
    'actualizar',
    'aplicar',
    'confirmar',
    'crear',
    // French
    'ajouter au panier',
    'enregistrer',
    's inscrire',
    'mettre a jour',
    'appliquer',
    'confirmer',
    'creer',
    'valider',
    // German
    'in den warenkorb',
    'speichern',
    'abonnieren',
    'registrieren',
    'aktualisieren',
    'anwenden',
    'bestatigen',
    'erstellen',
    // Italian
    'aggiungi al carrello',
    'salva',
    'iscriviti',
    'registrati',
    'aggiorna',
    'applica',
    'conferma',
    'crea',
    // Portuguese
    'adicionar ao carrinho',
    'salvar',
    'inscrever',
    'registrar',
    'atualizar',
    'criar',
    // Dutch
    'in winkelwagen',
    'toevoegen aan winkelwagen',
    'opslaan',
    'abonneren',
    'registreren',
    'bijwerken',
    'toepassen',
    'bevestigen',
    // Turkish
    'sepete ekle',
    'kaydet',
    'abone ol',
    'kayıt ol',
    'guncelle',
    'uygula',
    'onayla',
    // Russian
    'в корзину',
    'добавить в корзину',
    'сохранить',
    'подписаться',
    'зарегистрироваться',
    'обновить',
    'применить',
    'подтвердить',
    // Arabic
    'اضف الى السلة',
    'حفظ',
    'اشترك',
    'تسجيل',
    'تحديث',
    'تطبيق',
    'تاكيد',
    // Urdu
    'کارٹ میں شامل کریں',
    'محفوظ کریں',
    'رجسٹر کریں',
    // Hindi
    'कार्ट में जोड़ें',
    'सहेजें',
    'सदस्यता लें',
    'रजिस्टर करें',
    // Chinese
    '加入购物车',
    '加入購物車',
    '保存',
    '订阅',
    '注册',
    '提交',
    // Japanese
    'カートに入れる',
    '登録',
    '更新',
    // Korean
    '장바구니',
    '저장',
    '등록',
  ],
};

/** Scripts written without spaces between words: their keywords match anywhere in the text. */
const NO_SPACE_SCRIPT =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u;

/** Latin and Arabic diacritics that people leave out as often as they type them. */
const STRIPPED_MARKS = /[̀-ͯؐ-ًؚ-ٰٟ]/g;

/**
 * Lower case, compatibility forms folded, Latin accents and Arabic vowel marks removed, punctuation
 * turned into single spaces. `Löschen`, `LOSCHEN` and `löschen!` all become `loschen`.
 */
export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(STRIPPED_MARKS, '')
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim();
}

interface CompiledKeyword {
  phrase: string;
  anywhere: boolean;
}

function compile(words: readonly string[]): CompiledKeyword[] {
  return words.map((word) => {
    const phrase = normalizeText(word);
    return { phrase, anywhere: NO_SPACE_SCRIPT.test(phrase) };
  });
}

const COMPILED: Readonly<Record<KeywordCategory, readonly CompiledKeyword[]>> = {
  payment: compile(KEYWORDS.payment),
  destructive: compile(KEYWORDS.destructive),
  sensitive: compile(KEYWORDS.sensitive),
  state_changing: compile(KEYWORDS.state_changing),
};

/** The first keyword of `category` found in `text`, or undefined. */
export function findKeyword(text: string, category: KeywordCategory): string | undefined {
  const normalized = normalizeText(text);
  if (normalized === '') return undefined;
  const padded = ` ${normalized} `;
  const hit = COMPILED[category].find((k) =>
    k.anywhere ? normalized.includes(k.phrase) : padded.includes(` ${k.phrase} `),
  );
  return hit?.phrase;
}
