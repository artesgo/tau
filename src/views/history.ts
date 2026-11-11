export const HISTORY_KEY = "cook-history";

// recipe id -> cook timestamps (ms since epoch)
type CookHistory = Record<string, number[]>;

export function loadHistory(): CookHistory {
	try {
		const saved = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "{}");
		return saved && typeof saved === "object" ? saved : {};
	} catch {
		return {};
	}
}

export function recordCook(history: CookHistory, id: number): CookHistory {
	return { ...history, [id]: [...(history[id] ?? []), Date.now()] };
}

export function timeAgo(then: number, now = Date.now()): string {
	const days = Math.floor((now - then) / 86_400_000);
	if (days <= 0) return "today";
	if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;
	const weeks = Math.floor(days / 7);
	if (weeks < 5) return `${weeks} week${weeks === 1 ? "" : "s"} ago`;
	const months = Math.floor(days / 30);
	if (months < 12) return `${months} month${months === 1 ? "" : "s"} ago`;
	const years = Math.floor(days / 365);
	return `${years} year${years === 1 ? "" : "s"} ago`;
}

// "Made 3 times, last made 2 weeks ago" — null when never cooked
export function historyLine(times: number[] | undefined): string | null {
	if (!times?.length) return null;
	const count = times.length;
	const last = Math.max(...times);
	return `Made ${count} time${count === 1 ? "" : "s"}, last made ${timeAgo(last)}`;
}
