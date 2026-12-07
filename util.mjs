export function element(tag, options = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(options)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (value !== false && value != null) node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children);
  return node;
}

export const button = (text, click, kind = 'quiet') =>
  element('button', { type: 'button', class: 'button button-' + kind, text, onclick: click });

export function limit(promise, ms) {
  let timer;
  const deadline = new Promise((resolve, reject) => { timer = setTimeout(() => reject(Error('timeout')), ms); });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}
