// Looks for the board off the main thread, so the screen stays smooth. In: {id, img, near, quick}. Out: {id, r}.
importScripts('vision.js?v=5');
onmessage = ({ data: { id, img, near, quick } }) => postMessage({ id, r: Vision.locate(img, near, quick) });
