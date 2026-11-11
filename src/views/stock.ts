export const STOCK_KEY = "fridge-stock";

// views signal each other through this event; the nav's shopping badge
// recomputes the cart count on it whenever a view writes derived data
export const PANTRY_EVENT = "moo-pantry";

// fires when another view changes the pantry catalog (categories/ingredients)
export const CATALOG_EVENT = "moo-catalog";

export function notifyCatalog() {
	window.dispatchEvent(new Event(CATALOG_EVENT));
}

export function notifyPantry(stock?: Record<string, boolean>) {
	window.dispatchEvent(new CustomEvent(PANTRY_EVENT, { detail: stock }));
}

// callers that change stock pass the new map so mounted views can follow it
export function saveStock(stock: Record<string, boolean>) {
	localStorage.setItem(STOCK_KEY, JSON.stringify(stock));
	notifyPantry(stock);
}

export type Category = { id: number; name: string; items: string[] };

export function loadStock(): Record<string, boolean> {
	try {
		const saved = JSON.parse(localStorage.getItem(STOCK_KEY) ?? "{}");
		return saved && typeof saved === "object" ? saved : {};
	} catch {
		return {};
	}
}

// names the stock matching runs against; tap water is always around
export function stockedNames(stocked: Record<string, boolean>): string[] {
	return [
		"water",
		...Object.keys(stocked)
			.filter((item) => stocked[item])
			.map((item) => item.toLowerCase()),
	];
}

// only markdown task list lines ("- [ ] item") count as ingredients
const TASK_LINE = /^\s*[-*]\s*\[[ xX]\]\s*/;

// shortcut: names match on substrings with a trailing "s" ignored, so
// "bananas" matches "banana" but irregular plurals and quantities do not;
// parse ingredient names properly if that starts mattering.
function mentions(line: string, name: string): boolean {
	return line.includes(name) || line.includes(name.replace(/s$/, ""));
}

export function stockLines(ingredients: string, inStock: string[]) {
	return ingredients.split("\n").map((raw) => {
		const match = raw.match(TASK_LINE);
		const text = match ? raw.slice(match[0].length).trim() : "";
		return {
			raw,
			text,
			matched: !!match,
			stocked: !!match && inStock.some((name) => mentions(text.toLowerCase(), name)),
		};
	});
}

export function stockStatus(ingredients: string, inStock: string[]) {
	const lines = stockLines(ingredients, inStock).filter(({ matched }) => matched);
	const missing = lines.filter(({ stocked }) => !stocked).length;
	// recipes with no ingredient lines sort last instead of looking ready
	return { missing: lines.length ? missing : Number.POSITIVE_INFINITY, total: lines.length };
}

// view modal ticks the task list boxes to match what is in stock
export function annotateStock(ingredients: string, inStock: string[]) {
	return stockLines(ingredients, inStock)
		.map(({ raw, matched, stocked }) =>
			matched ? raw.replace(/\[[ xX]\]/, stocked ? "[x]" : "[ ]") : raw,
		)
		.join("\n");
}

// one recipe's missing lines resolved against the pantry catalog: a line
// that names a catalog item becomes that item (and its category), anything
// else keeps its line text and lands in unmapped
export function missingItems(
	ingredients: string,
	categories: Category[],
	inStock: string[],
): { items: { name: string; category: string }[]; unmapped: string[] } {
	const catalog = categories.flatMap((category) =>
		category.items.map((item) => ({ item, category: category.name, lower: item.toLowerCase() })),
	);
	const items: { name: string; category: string }[] = [];
	const unmapped: string[] = [];
	for (const { text, matched, stocked } of stockLines(ingredients, inStock)) {
		if (!matched || stocked) continue;
		// the longest catalog name a line mentions wins ("olive oil" over "oil")
		const best = catalog
			.filter((entry) => mentions(text.toLowerCase(), entry.lower))
			.sort((a, b) => b.lower.length - a.lower.length)[0];
		if (best) {
			if (!items.some((item) => item.name === best.item)) {
				items.push({ name: best.item, category: best.category });
			}
		} else if (!unmapped.includes(text)) {
			unmapped.push(text);
		}
	}
	return { items, unmapped };
}
