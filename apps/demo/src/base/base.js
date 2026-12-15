const status = document.querySelector("#offline");
if (status instanceof HTMLElement && "serviceWorker" in navigator) {
    navigator.serviceWorker.ready.then(() => {
        status.hidden = false;
    });
}
