import { title } from "./copy.ts";

const button = document.querySelector("button");
button.addEventListener("click", () => {
    const expanded = button.getAttribute("aria-pressed") !== "true";
    button.setAttribute("aria-pressed", String(expanded));
    const heading = document.querySelector("h1");
    heading.textContent = title(expanded);
});
