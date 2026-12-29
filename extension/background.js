// Sends text to the Flowloom app on this computer. Nothing goes anywhere else.
const APP = 'http://localhost:5173/';
const MAX = 500_000;

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: 'open', title: 'Open in Flowloom', contexts: ['page', 'selection'] });
});

async function send(tab) {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    // The selection, or else the text of a raw JSON, YAML, XML or CSV page.
    func: () => String(getSelection()) || document.querySelector('body > pre')?.textContent || '',
  });
  const text = result.slice(0, MAX);
  if (!text.trim()) return;
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  // After the # sign, so the text is never sent to a server.
  chrome.tabs.create({ url: `${APP}#open=${btoa(binary)}` });
}

chrome.action.onClicked.addListener(send);
chrome.contextMenus.onClicked.addListener((_info, tab) => send(tab));
