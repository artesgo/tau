import { useEffect, useState } from "react";
import "./home.css";
import { FRIDGE } from "./ingredients";
import { loadStock, STOCK_KEY } from "./stock";

function Home() {
	const [query, setQuery] = useState("");
	const [inStockOnly, setInStockOnly] = useState(false);
	const [stocked, setStocked] = useState<Record<string, boolean>>(loadStock);
	// shortcut: selections live in this webview's localStorage, so they are per
	// origin and lost if the webview data is cleared; move to a JSON file if it
	// must be shareable with the backend.
	useEffect(() => {
		localStorage.setItem(STOCK_KEY, JSON.stringify(stocked));
	}, [stocked]);
	const needle = query.trim().toLowerCase();
	const categories = FRIDGE.map(({ category, items }) => ({
		category,
		items: needle
			? items.filter(
					(item) =>
						item.toLowerCase().includes(needle) &&
						((stocked[item] && inStockOnly) || !inStockOnly || !!query),
				)
			: items.filter(
					(item) => (stocked[item] && inStockOnly) || !inStockOnly || !!query,
				),
	})).filter(({ items }) => items.length);

	return (
		<div className="fridge">
			<h1>In the Pantry</h1>
			<div className="flex">
				<input
					className="fridge-search"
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
						onChange={() =>
							setInStockOnly((inStock) => (!inStock))
						}
					/>
					In Stock Only
				</label>
			</div>
			{needle && !categories.length && <p>No ingredients match.</p>}
			<div className="fridge-grid">
				{categories.map(({ category, items }) => (
					<section key={category} className="fridge-category">
						<h2>{category}</h2>
						<ul>
							{items.map((item) => (
								<li key={item}>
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
								</li>
							))}
						</ul>
					</section>
				))}
			</div>
		</div>
	);
}

export default Home;
