import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { loadCart, saveCart, type CartItem } from "./cart";
import { isBackdropClick } from "./dialog";
import "./shopping.css";
import { loadStock, notifyCatalog, PANTRY_EVENT, saveStock, type Category } from "./stock";

// count of items to buy, shown on the nav; follows the cart on the event
// that cart writes dispatch
export function useShoppingCount() {
	const [count, setCount] = useState(() => loadCart().length);
	useEffect(() => {
		const sync = () => setCount(loadCart().length);
		window.addEventListener(PANTRY_EVENT, sync);
		return () => window.removeEventListener(PANTRY_EVENT, sync);
	}, []);
	return count;
}

function Shopping() {
	const [cart, setCart] = useState<CartItem[]>(loadCart);
	const [categories, setCategories] = useState<Category[]>([]);
	const [error, setError] = useState("");
	const [newCategory, setNewCategory] = useState("");
	const [prompt, setPrompt] = useState<"checked" | "remaining" | null>(null);
	const promptRef = useRef<HTMLDialogElement>(null);

	// native <dialog> handles the backdrop, focus trap and Escape for us
	useEffect(() => {
		const dialog = promptRef.current;
		if (!dialog) return;
		if (prompt && !dialog.open) dialog.showModal();
		if (!prompt && dialog.open) dialog.close();
	}, [prompt]);

	// category options for assigning unmapped ingredients; also re-files cart
	// entries whose pantry ingredient was deleted in Home as unmapped
	const loadCategories = () =>
		invoke<Category[]>("get_ingredients")
			.then((all) => {
				setCategories(all);
				return all;
			})
			.catch((e) => {
				setError(String(e));
				return null;
			});

	useEffect(() => {
		loadCategories().then((all) => {
			// leave the cart alone if the catalog could not be read
			if (!all) return;
			const names = new Set(
				all.flatMap((category) => category.items.map((item) => item.toLowerCase())),
			);
			let changed = false;
			const next = cart.map((item) => {
				if (item.category === null || names.has(item.name.toLowerCase())) return item;
				changed = true;
				return { ...item, category: null };
			});
			if (changed) update(next);
		});
	}, []);

	// every write goes through here so the list and the nav badge stay in sync
	const update = (next: CartItem[]) => {
		setCart(next);
		saveCart(next);
	};

	// Finish asks what to do with the ticked items, then about the rest
	const finish = () => {
		if (cart.some((item) => item.checked)) setPrompt("checked");
		else if (cart.length) setPrompt("remaining");
	};

	// ticked items go back into the pantry stock, then leave the cart
	const stockChecked = () => {
		const stocked = loadStock();
		for (const { name, category, checked } of cart) {
			if (checked && category !== null) stocked[name] = true;
		}
		saveStock(stocked);
		const left = cart.filter((item) => !item.checked);
		update(left);
		setPrompt(left.length ? "remaining" : null);
	};

	// ticking an item marks it bought; Finish removes it
	const toggle = (name: string) =>
		update(cart.map((item) => (item.name === name ? { ...item, checked: !item.checked } : item)));

	const removeRest = () => {
		update([]);
		setPrompt(null);
	};

	// a category created from here shows up in the selects below
	const addCategory = async (e: FormEvent) => {
		e.preventDefault();
		const name = newCategory.trim();
		if (!name) return;
		try {
			await invoke("add_category", { name });
			setNewCategory("");
			setError("");
			await loadCategories();
			notifyCatalog();
		} catch (e) {
			setError(String(e));
		}
	};

	// an unmapped ingredient the user placed by hand: create it in the pantry
	// under the chosen category and file the cart entry with it
	const createIngredient = async (original: string, name: string, categoryId: number) => {
		const category = categories.find((c) => c.id === categoryId);
		if (!category || !name) return;
		try {
			await invoke("add_ingredient", { categoryId, name });
			const originalItem = cart.find((item) => item.name === original) ?? {
				name: original,
				category: null,
			};
			update([
				...cart.filter((item) => item.name !== original),
				{ ...originalItem, name, category: category.name },
			]);
			setError("");
			notifyCatalog();
		} catch (e) {
			setError(String(e));
		}
	};

	const sections = Object.entries(
		cart.reduce<Record<string, CartItem[]>>((groups, item) => {
			if (item.category !== null) (groups[item.category] ??= []).push(item);
			return groups;
		}, {}),
	);
	const unmapped = cart.filter((item) => item.category === null);
	// every recipe that contributed to the cart; a recipe disappears from
	// here when its last ingredient is removed
	const recipeNames = [
		...new Set(cart.flatMap((item) => (item.recipe ? [item.recipe] : []))),
	];

	return (
		<div className="shopping">
			<h1>Shopping list</h1>
			{recipeNames.length > 0 && (
				<p className="shopping-recipe">Shopping for {recipeNames.join(", ")}</p>
			)}
			<div className="shopping-title">
				<button type="button" onClick={finish} disabled={!cart.length}>
					Finish
				</button>
			</div>
			{error && <p className="error">{error}</p>}
			{sections.length > 0 && (
				<div className="shopping-grid">
					{sections.map(([category, items]) => (
						<section key={category} className="shopping-category">
							<h2>{category}</h2>
							<ul>
								{items.map((item) => (
									<li key={item.name}>
										<label>
											<input
												type="checkbox"
												checked={!!item.checked}
												onChange={() => toggle(item.name)}
											/>{" "}
											{item.name}
										</label>
									</li>
								))}
							</ul>
						</section>
					))}
				</div>
			)}
			{unmapped.length > 0 && (
				<section className="shopping-category shopping-unmapped">
					<h2>Not in the pantry</h2>
					<p className="shopping-note">
						These ingredients are not in In the Pantry. Assign each one a category to add
						it there.
					</p>
					<form className="shopping-new" onSubmit={addCategory}>
						<input
							aria-label="New category"
							placeholder="New category"
							value={newCategory}
							onChange={(e) => setNewCategory(e.target.value)}
						/>
						<button type="submit">Add category</button>
					</form>
					<ul>
						{unmapped.map((item) => (
							<li key={item.name}>
								<form
									className="shopping-new"
									onSubmit={(e) => {
										e.preventDefault();
										const data = new FormData(e.currentTarget);
										createIngredient(
											item.name,
											String(data.get("name")).trim(),
											Number(data.get("category")),
										);
									}}
								>
									<input
										name="name"
										defaultValue={item.name}
										aria-label={`Ingredient name for ${item.name}`}
									/>
									<select
										name="category"
										defaultValue={categories[0]?.id}
										aria-label={`Category for ${item.name}`}
									>
										{categories.map((category) => (
											<option key={category.id} value={category.id}>
												{category.name}
											</option>
										))}
									</select>
									<button type="submit">Add to pantry</button>
								</form>
							</li>
						))}
					</ul>
				</section>
			)}
			{!sections.length && !unmapped.length && (
				<p className="shopping-empty">Nothing to buy.</p>
			)}
			<dialog
				ref={promptRef}
				className="recipe-modal"
				aria-labelledby="finish-title"
				onClose={() => setPrompt(null)}
				onClick={(e) => isBackdropClick(e) && setPrompt(null)}
			>
				{prompt === "checked" && (
					<>
						<h2 id="finish-title">Mark checked items in stock?</h2>
						<p>
							Add the {cart.filter((item) => item.checked).length} checked item(s) to
							In the Pantry and remove them from the shopping list?
						</p>
						<div className="row">
							<button onClick={stockChecked}>Mark in stock</button>
							<button onClick={() => setPrompt(cart.length ? "remaining" : null)}>
								Skip
							</button>
						</div>
					</>
				)}
				{prompt === "remaining" && (
					<>
						<h2 id="finish-title">Remove the rest?</h2>
						<p>Remove the {cart.length} remaining item(s) from the shopping list?</p>
						<div className="row">
							<button onClick={removeRest}>Remove</button>
							<button onClick={() => setPrompt(null)}>Keep</button>
						</div>
					</>
				)}
			</dialog>
		</div>
	);
}

export default Shopping;
