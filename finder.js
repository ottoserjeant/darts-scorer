// Looks for the board off the main thread, so the screen stays smooth. In: {id, img, near}. Out: {id, r}.
importScripts('vision.js');
onmessage = ({ data: { id, img, near } }) => postMessage({ id, r: Vision.locate(img, near) });
