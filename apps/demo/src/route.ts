export function trackWalk(progress: HTMLOutputElement) {
    const stops = [...document.querySelectorAll<HTMLInputElement>('input[name="visited"]')];
    const key = "riga:old-town:visited";
    const visited = () => stops.filter((stop) => stop.checked).map((stop) => stop.value);
    function update() {
        const count = visited().length;
        progress.value =
            count === stops.length ? "Walk complete!" : `${count} of ${stops.length} stops visited`;
    }

    try {
        const saved = localStorage.getItem(key)?.split(",");
        if (saved) for (const stop of stops) stop.checked = saved.includes(stop.value);
    } catch {
        // Storage can be disabled; the checklist still works for this visit.
    }
    update();
    for (const stop of stops) {
        stop.addEventListener("change", () => {
            update();
            try {
                localStorage.setItem(key, visited().join(","));
            } catch {
                // The in-page progress remains available.
            }
        });
    }
}
