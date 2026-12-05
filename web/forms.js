export function node(tag, text, className) {
  const result = document.createElement(tag);
  if (text !== undefined) result.textContent = text;
  if (className) result.className = className;
  return result;
}

export function clockMinutes(clock) {
  const [hour, minute] = clock.split(':').map(Number);
  return hour * 60 + minute;
}

export function clockText(start, minute) {
  const total = clockMinutes(start) + minute;
  return [Math.floor(total / 60), total % 60].map(number => String(number).padStart(2, '0')).join(':');
}

export function table(headers, rows) {
  const wrap = node('div', undefined, 'table-scroll');
  const result = node('table');
  wrap.append(result);
  const header = result.createTHead().insertRow();
  for (const text of headers) {
    const cell = node('th', text);
    cell.scope = 'col';
    header.append(cell);
  }
  const body = result.createTBody();
  for (const row of rows) {
    const line = body.insertRow();
    for (const text of row) line.insertCell().textContent = text;
  }
  return wrap;
}

export async function request(path, data) {
  const response = await fetch(path, data === undefined ? undefined : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  const parsed = await response.json();
  if (!response.ok) {
    const error = new Error(parsed.error ?? '请求未完成。');
    error.field = parsed.field;
    error.status = response.status;
    throw error;
  }
  return parsed;
}

export function inputLabel(label, value, settings) {
  const labelElement = node('label', label);
  const input = node('input');
  input.value = value ?? '';
  for (const [name, option] of Object.entries(settings)) input[name] = option;
  labelElement.append(input);
  return [labelElement, input];
}

export function selectLabel(label, value, choices) {
  const labelElement = node('label', label);
  const select = node('select');
  for (const [key, text] of choices) select.append(new Option(text, key));
  select.value = value;
  labelElement.append(select);
  return [labelElement, select];
}

export function param(path, query) {
  const url = new URL(path, location.origin);
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined && value !== null) url.searchParams.set(name, value);
  }
  return url.pathname + url.search;
}
