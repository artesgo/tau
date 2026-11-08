export const STOCK_KEY = "fridge-stock";

export function loadStock(): Record<string, boolean> {
	try {
		const saved = JSON.parse(localStorage.getItem(STOCK_KEY) ?? "{}");
		return saved && typeof saved === "object" ? saved : {};
	} catch {
		return {};
	}
}
