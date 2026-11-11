import { useEffect, useState, type ComponentType } from "react";
import "./App.css";
import { CartIcon } from "./icons/CartIcon";
import { HomeIcon } from "./icons/HomeIcon";
import { RecipesIcon } from "./icons/RecipesIcon";
import { StarIcon } from "./icons/StarIcon";
import Home from "./views/Home";
import Ratings from "./views/Ratings";
import Recipes from "./views/Recipes";
import Shopping, { useShoppingCount } from "./views/Shopping";

type View = "In the Pantry" | "Recipes" | "Ratings" | "Shopping";

const VIEWS: { title: View; icon: ComponentType }[] = [
	{ title: "In the Pantry", icon: HomeIcon },
	{ title: "Recipes", icon: RecipesIcon },
	{ title: "Ratings", icon: StarIcon },
	{ title: "Shopping", icon: CartIcon },
];

function App() {
	const [view, setView] = useState<View>("In the Pantry");
	const shoppingCount = useShoppingCount();

	useEffect(() => {
		const block = (e: MouseEvent) => e.preventDefault();
		document.addEventListener("contextmenu", block);
		return () => document.removeEventListener("contextmenu", block);
	}, []);

	// markdown editor picks up its dark theme from this attribute
	useEffect(() => {
		const mq = matchMedia("(prefers-color-scheme: dark)");
		const apply = () => {
			document.body.dataset.colorMode = mq.matches ? "dark" : "light";
		};
		apply();
		mq.addEventListener("change", apply);
		return () => mq.removeEventListener("change", apply);
	}, []);

	return (
		<div className="app">
			<nav className="navbar" aria-label="Main">
				{VIEWS.map(({ title, icon: Icon }) => (
					<button
						key={title}
						className={view === title ? "active" : ""}
						aria-current={view === title ? "page" : undefined}
						onClick={() => setView(title)}
					>
						<span className="nav-icon">
							<Icon />
							{title === "Shopping" && shoppingCount > 0 && (
								<span className="nav-badge">{shoppingCount}</span>
							)}
						</span>
						<span className="nav-label">{title}</span>
					</button>
				))}
			</nav>
			<main className="container">
				{/* kept mounted so unsaved recipe drafts survive view switches */}
				<div hidden={view !== "In the Pantry"}>
					<Home />
				</div>
				<div hidden={view !== "Recipes"}>
					<Recipes />
				</div>
				{view === "Ratings" && <Ratings />}
				{view === "Shopping" && <Shopping />}
			</main>
		</div>
	);
}

export default App;
