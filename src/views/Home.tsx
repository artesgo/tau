import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { CartIcon } from "../icons/CartIcon";
import { DeleteIcon } from "../icons/DeleteIcon";
import { EditIcon } from "../icons/EditIcon";
import { loadCart, saveCart } from "./cart";
import { isBackdropClick } from "./dialog";
import "./home.css";
import { CATALOG_EVENT, loadStock, notifyPantry, PANTRY_EVENT, saveStock, type Category } from "./stock";

function Home() {
	const [categories, setCategories] = useState<Category[]>([]);
	const [query, setQuery] = useState("");
	const [inStockOnly, setInStockOnly] = useState(false);
	const [stocked, setStocked] = useState<Record<string, boolean>>(loadStock);
	const [categoryName, setCategoryName] = useState("");
	const [newItems, setNewItems] = useState<Record<number, string>>({});
	const [editing, setEditing] = useState<{ categoryId: number; item: string } | null>(null);
	const [pendingMove, setPendingMove] = useState<{
		name: string;
		from: Category;
		to: Category;
	} | null>(null);
	const [error, setError] = useState("");
	const moveRef = useRef<HTMLDialogElement>(null);

	// native <dialog> handles the backdrop, focus trap and Escape for us
	useEffect(() => {
		const dialog = moveRef.current;
		if (!dialog) return;
		if (pendingMove && !dialog.open) dialog.showModal();
		if (!pendingMove && dialog.open) dialog.close();
	}, [pendingMove]);

	const refresh = () =>
		invoke<Category[]>("get_ingredients")
			.then(setCategories)
			.catch((e) => setError(String(e)));

	useEffect(() => {
		refresh();
	}, []);

	// the shopping list can create categories and ingredients in the pantry
	useEffect(() => {
		window.addEventListener(CATALOG_EVENT, refresh);
		return () => window.removeEventListener(CATALOG_EVENT, refresh);
	}, []);

	// shortcut: selections live in this webview's localStorage, so they are per
	// origin and lost if the webview data is cleared; move to a JSON file if it
	// must be shareable with the backend.
	useEffect(() => {
		// stock changes what recipes are missing, so the shopping badge follows
		saveStock(stocked);
	}, [stocked]);

	// another view (shopping) can mark items in stock; follow the map it sends
	useEffect(() => {
		const sync = (e: Event) => {
			const next = (e as CustomEvent<Record<string, boolean> | undefined>).detail;
			if (next) setStocked(next);
		};
		window.addEventListener(PANTRY_EVENT, sync);
		return () => window.removeEventListener(PANTRY_EVENT, sync);
	}, []);

	const run = async (command: string, args?: Record<string, unknown>) => {
		try {
			await invoke(command, args);
			setError("");
			await refresh();
			// pantry edits change what recipes can map to; keep the badge live
			notifyPantry();
			return true;
		} catch (e) {
			setError(String(e));
			return false;
		}
	};

	const addCategory = (e: FormEvent) => {
		e.preventDefault();
		if (!categoryName.trim()) return;
		run("add_category", { name: categoryName });
		setCategoryName("");
	};

	const addIngredient = (e: FormEvent, category: Category) => {
		e.preventDefault();
		const name = (newItems[category.id] ?? "").trim();
		if (!name) return;
		const existing = categories.find((c) =>
			c.items.some((item) => item.toLowerCase() === name.toLowerCase()),
		);
		if (existing) {
			if (existing.id === category.id) {
				setError("ingredient already exists in this category");
				return;
			}
			setPendingMove({ name, from: existing, to: category });
			return;
		}
		run("add_ingredient", { categoryId: category.id, name });
		setNewItems((all) => ({ ...all, [category.id]: "" }));
	};

	// put the pantry item on the shopping list unless it is already there
	const addToCart = (name: string, category: Category) => {
		const cart = loadCart();
		if (cart.some((item) => item.name.toLowerCase() === name.toLowerCase())) return;
		saveCart([...cart, { name, category: category.name }]);
	};

	const confirmMove = async () => {
		if (!pendingMove) return;
		const { name, to } = pendingMove;
		setPendingMove(null);
		if (await run("move_ingredient", { categoryId: to.id, name })) {
			setNewItems((all) => ({ ...all, [to.id]: "" }));
		}
	};

	const commitRename = async (categoryId: number, from: string, value: string) => {
		setEditing(null);
		const to = value.trim();
		if (!to || to === from) return;
		if (await run("rename_ingredient", { categoryId, from, to })) {
			// keep the in-stock tick with the ingredient it belonged to
			setStocked((all) => {
				if (!all[from]) return all;
				const next = { ...all };
				delete next[from];
				next[to] = true;
				return next;
			});
		}
	};

	const needle = query.trim().toLowerCase();
	const visible = categories
		.map(({ id, name, items }) => ({
			id,
			name,
			items: items.filter(
				(item) =>
					(!needle || item.toLowerCase().includes(needle)) &&
					(!inStockOnly || stocked[item] || !!needle),
			),
		}))
		.filter(({ items }) => items.length || (!needle && !inStockOnly));

	return (
		<div className="fridge">
			<h1>In the Pantry</h1>
			<div className="half-flex">
				<input
					className="fridge-search "
					type="search"
					placeholder="Search ingredients"
					aria-label="Search ingredients"
					value={query}
					onChange={(e) => setQuery(e.target.value)}
				/>
				<label className="in-stock-only">
					<input
						type="checkbox"
						checked={inStockOnly}
						onChange={() => setInStockOnly((inStock) => !inStock)}
					/>
					In Stock Only
				</label>
			</div>
			<form className="fridge-add half-flex" onSubmit={addCategory}>
				<input
					placeholder="New category"
					aria-label="New category"
					value={categoryName}
					onChange={(e) => setCategoryName(e.target.value)}
				/>
				<button type="submit">Add category</button>
			</form>
			{error && <p className="error">{error}</p>}
			{needle && !visible.length && <p>No ingredients match.</p>}
			<div className="fridge-grid">
				{visible.map((category) => (
					<section key={category.id} className="fridge-category">
						<h2>{category.name}</h2>
						<ul>
							{category.items.map((item) =>
								editing?.categoryId === category.id && editing.item === item ? (
									<li key={item}>
										<input
											className="rename-input"
											autoFocus
											defaultValue={item}
											aria-label={`Rename ${item}`}
											onBlur={(e) =>
												commitRename(category.id, item, e.target.value)
											}
											onKeyDown={(e) => {
												// Enter commits through blur so it runs once
												if (e.key === "Enter") e.currentTarget.blur();
												if (e.key === "Escape") setEditing(null);
											}}
										/>
									</li>
								) : (
									<li key={item} className="flex space-between">
										<label>
											<input
												type="checkbox"
												checked={!!stocked[item]}
												onChange={() =>
													setStocked((all) => ({ ...all, [item]: !all[item] }))
												}
											/>
											{item}
										</label>
										<div>
											<button
												className="item-action"
												aria-label={`Add ${item} to cart`}
												title="Add to cart"
												onClick={() => addToCart(item, category)}
											>
												<CartIcon />
											</button>
											<button
												className="item-action"
												aria-label={`Rename ${item}`}
												title="Rename"
												onClick={() =>
													setEditing({ categoryId: category.id, item })
												}
											>
												<EditIcon />
											</button>
											<button
												className="item-action danger"
												aria-label={`Delete ${item}`}
												title="Delete"
												onClick={() =>
													run("delete_ingredient", {
														categoryId: category.id,
														name: item,
													})
												}
											>
												<DeleteIcon />
											</button>
										</div>
									</li>
								),
							)}
						</ul>
						<form
							className="fridge-add"
							onSubmit={(e) => addIngredient(e, category)}
						>
							<input
								placeholder="Add ingredient"
								aria-label={`Add ingredient to ${category.name}`}
								value={newItems[category.id] ?? ""}
								onChange={(e) =>
									setNewItems((all) => ({
										...all,
										[category.id]: e.target.value,
									}))
								}
							/>
							<button type="submit">Add</button>
						</form>
					</section>
				))}
			</div>
			<dialog
				ref={moveRef}
				className="recipe-modal"
				aria-labelledby="move-title"
				onClose={() => setPendingMove(null)}
				onClick={(e) => isBackdropClick(e) && setPendingMove(null)}
			>
				{pendingMove && (
					<>
						<h2 id="move-title">Ingredient already exists</h2>
						<p>
							<strong>{pendingMove.name}</strong> is already in{" "}
							{pendingMove.from.name}. Move it to {pendingMove.to.name}?
						</p>
						<div className="row">
							<button onClick={confirmMove}>Move</button>
							<button onClick={() => setPendingMove(null)}>Cancel</button>
						</div>
					</>
				)}
			</dialog>
		</div>
	);
}

export default Home;
