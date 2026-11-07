import { useState } from "react";
import "./App.css";
import Home from "./views/Home";
import Recipes from "./views/Recipes";

function App() {
  let [view, setView] = useState('Home')

	const VIEWS: { link: string; title: string; icon: string }[] = [
		{ link: "home", title: "Home", icon: "A" },
		{ link: "recipes", title: "Recipes", icon: "B" },
	];
	
	document.addEventListener("contextmenu", (e) => e.preventDefault());

	return (
		<>
			<nav className="navbar">
				{VIEWS.map((view: { link: string; title: string; icon: string }) => (
					<button
						key={view.link}
						onClick={(e) => {
							setView(view.title);
							e.preventDefault();
						}}
					>
						{view.title}
					</button>
				))}
			</nav>
			<main className="container">
				{view === "Home" && <Home />}
				{view === "Recipes" && <Recipes />}
			</main>
		</>
	);
}

export default App;
