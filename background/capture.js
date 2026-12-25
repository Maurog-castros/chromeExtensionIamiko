// One capture feeds both the chat thumbnail and the model, so both show the same view.
export async function captureTab(tab) {
  const take = () => chrome.tabs.captureVisibleTab(tab.windowId, {format:"jpeg", quality:90});
  const source = await take().catch(async error => {
    // Chrome allows two captures per second.
    if (!error.message.includes("MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND")) throw error;
    await new Promise(resolve => setTimeout(resolve, 1000));
    return take();
  });
  // captureVisibleTab takes whatever is in front, so discard it if the user changed tabs meanwhile.
  const now = await chrome.tabs.get(tab.id);
  if (!now.active || now.url !== tab.url) throw new Error("La pestaña cambió durante la captura.");
  const bytes = Uint8Array.from(atob(source.split(",")[1]), c => c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], {type:"image/jpeg"}));
  try {
    return {image:await resize(bitmap, 1280), thumbnail:await resize(bitmap, 480), title:tab.title || tab.url, url:tab.url};
  } finally { bitmap.close(); }
}

async function resize(bitmap, maxWidth) {
  const scale = Math.min(1, maxWidth / bitmap.width);
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.max(1, Math.round(bitmap.height * scale)));
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await canvas.convertToBlob({type:"image/jpeg", quality:.7});
  let binary = "";
  for (const byte of new Uint8Array(await blob.arrayBuffer())) binary += String.fromCharCode(byte);
  return "data:image/jpeg;base64," + btoa(binary);
}
