// A shared portfolio's page comes with the portfolio in it (server/src/api/portfolios.js), so the app can show
// it without asking the server again.

/** The portfolio in the page, if it's this one. Taken once: after that the app asks the server as usual. */
export function takeInlinePortfolio(id) {
  if (typeof document === 'undefined') return null;
  const element = document.getElementById('pf-portfolio');
  if (!element) return null;
  element.remove();
  try {
    const portfolio = JSON.parse(element.textContent);
    return portfolio?.id === id && Array.isArray(portfolio.items) ? portfolio : null;
  } catch {
    return null;
  }
}
