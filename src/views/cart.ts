import { notifyPantry } from "./stock";

// shortcut: the cart lives in this webview's localStorage like stock and
// cook history, so it is lost when webview data is cleared; move to a JSON
// file if that becomes a problem.
export const CART_KEY = "shopping-cart";

// category is the pantry category the item was matched to, or null while
// the ingredient has not been found in the pantry yet; recipe is the title
// it was added from, absent for items added by hand from the pantry
export type CartItem = {
	name: string;
	category: string | null;
	checked?: boolean;
	recipe?: string;
};

export function loadCart(): CartItem[] {
	try {
		const store = JSON.parse(localStorage.getItem(CART_KEY) ?? "[]");
		if (!Array.isArray(store)) return [];
		return store.filter(
			(item): item is CartItem =>
				!!item &&
				typeof item.name === "string" &&
				(item.category === null || typeof item.category === "string") &&
				(item.checked === undefined || typeof item.checked === "boolean") &&
				(item.recipe === undefined || typeof item.recipe === "string"),
		);
	} catch {
		return [];
	}
}

export function saveCart(items: CartItem[]) {
	localStorage.setItem(CART_KEY, JSON.stringify(items));
	// the nav's missing-item count follows the cart on the same event
	notifyPantry();
}
