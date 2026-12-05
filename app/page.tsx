'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { filterProducts, products } from './products';

export default function Home() {
  const [query, setQuery] = useState('');
  const [goal, setGoal] = useState('');
  const [agentRunning, setAgentRunning] = useState(false);
  const [agentMessage, setAgentMessage] = useState('');
  const [agentError, setAgentError] = useState('');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [cartNotice, setCartNotice] = useState('');
  const cartNoticeTimer = useRef<number | null>(null);
  const filteredProducts = useMemo(() => filterProducts(query), [query]);
  const cartItemCount = Object.values(cart).reduce((total, quantity) => total + quantity, 0);
  const cartProducts = products.filter((product) => (cart[product.name] ?? 0) > 0);
  const subtotalInCents = cartProducts.reduce(
    (total, product) => total + product.priceInCents * cart[product.name],
    0
  );

  useEffect(() => () => {
    if (cartNoticeTimer.current !== null) {
      window.clearTimeout(cartNoticeTimer.current);
    }
  }, []);

  async function runAgent(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setAgentRunning(true);
    setAgentMessage('');
    setAgentError('');

    try {
      const response = await fetch('/api/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal })
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        const message = isRecord(payload) && typeof payload.error === 'string'
          ? payload.error
          : `The agent request failed (${response.status}).`;
        throw new Error(message);
      }
      if (!isRecord(payload) || typeof payload.query !== 'string' ||
          typeof payload.summary !== 'string') {
        throw new Error('The agent returned an invalid response.');
      }
      setQuery(payload.query);
      setAgentMessage(payload.summary);
    } catch (error) {
      setAgentError(error instanceof Error ? error.message : 'The local agent request failed.');
    } finally {
      setAgentRunning(false);
    }
  }

  function addToCart(product: (typeof products)[number]): void {
    if (product.stock !== 'In stock') {
      return;
    }
    setCart((current) => ({
      ...current,
      [product.name]: (current[product.name] ?? 0) + 1
    }));
    setCartNotice(`${product.name} added to your cart.`);
    if (cartNoticeTimer.current !== null) {
      window.clearTimeout(cartNoticeTimer.current);
    }
    cartNoticeTimer.current = window.setTimeout(() => {
      setCartNotice('');
      cartNoticeTimer.current = null;
    }, 3000);
  }

  function dismissCartNotice(): void {
    if (cartNoticeTimer.current !== null) {
      window.clearTimeout(cartNoticeTimer.current);
      cartNoticeTimer.current = null;
    }
    setCartNotice('');
  }

  function changeQuantity(productName: string, change: number): void {
    setCart((current) => {
      const quantity = (current[productName] ?? 0) + change;
      if (quantity <= 0) {
        const nextCart = { ...current };
        delete nextCart[productName];
        return nextCart;
      }
      return { ...current, [productName]: quantity };
    });
  }

  function removeFromCart(productName: string): void {
    setCart((current) => {
      const nextCart = { ...current };
      delete nextCart[productName];
      return nextCart;
    });
  }

  return (
    <div className="storefront">
      <div className="announcement">
        <span>FIELDNOTES SUPPLY / DEMO STORE</span>
        <span className="announcement-note">A small catalog for browser-agent testing</span>
      </div>

      <header className="site-header">
        <div className="header-inner">
          <a className="brand" href="#" aria-label="Fieldnotes Supply home" onClick={() => setCartOpen(false)}>
            <span className="brand-mark" aria-hidden="true">F</span>
            <span>FIELDNOTES<span className="brand-light"> SUPPLY</span></span>
          </a>
          {!cartOpen && (
            <nav className="main-nav" aria-label="Main navigation">
              <a href="#collection-title">Shop</a>
              <a href="#about">Our approach</a>
            </nav>
          )}
          <button
            className="cart-link"
            type="button"
            aria-label={cartOpen
              ? 'Close shopping cart'
              : `Shopping cart, ${cartItemCount} ${cartItemCount === 1 ? 'item' : 'items'}`}
            aria-expanded={cartOpen}
            onClick={() => setCartOpen((open) => !open)}
          >
            <span>Cart</span>
            <span className="cart-count" aria-live="polite">{cartItemCount}</span>
          </button>
        </div>
      </header>

      {cartNotice && (
        <div className="cart-toast">
          <span className="cart-toast-check" aria-hidden="true">✓</span>
          <p role="status">{cartNotice}</p>
          <button
            type="button"
            aria-label="Dismiss cart notification"
            onClick={dismissCartNotice}
          >
            ×
          </button>
        </div>
      )}

      <main>
        {cartOpen ? (
          <section className="cart-section" id="cart" aria-labelledby="cart-title">
            <button className="cart-return" type="button" onClick={() => setCartOpen(false)}>
              <span aria-hidden="true">←</span> Continue shopping
            </button>
            <div className="cart-heading">
              <div>
                <p className="eyebrow"><span className="eyebrow-line" /> YOUR SELECTION</p>
                <h1 id="cart-title">Shopping cart</h1>
              </div>
              <span className="cart-item-summary">
                {cartItemCount} {cartItemCount === 1 ? 'item' : 'items'}
              </span>
            </div>
            {cartProducts.length === 0 ? (
              <p className="cart-empty">Your cart is empty. Add an in-stock item to get started.</p>
            ) : (
              <>
                <ul className="cart-items">
                  {cartProducts.map((product) => {
                    const quantity = cart[product.name];
                    return (
                      <li className="cart-item" key={product.name}>
                        <div className="cart-item-details">
                          <h2>{product.name}</h2>
                          <span>{product.price} each</span>
                        </div>
                        <div className="cart-item-controls">
                          <button
                            type="button"
                            aria-label={`Decrease quantity for ${product.name}`}
                            disabled={quantity <= 1}
                            onClick={() => changeQuantity(product.name, -1)}
                          >
                            −
                          </button>
                          <output aria-label={`Quantity of ${product.name}`}>{quantity}</output>
                          <button
                            type="button"
                            aria-label={`Increase quantity for ${product.name}`}
                            onClick={() => changeQuantity(product.name, 1)}
                          >
                            +
                          </button>
                          <button
                            className="remove-item"
                            type="button"
                            aria-label={`Remove ${product.name} from cart`}
                            onClick={() => removeFromCart(product.name)}
                          >
                            Remove
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
                <div className="cart-subtotal">
                  <span>Subtotal</span>
                  <strong>
                    {new Intl.NumberFormat('en-US', {
                      style: 'currency',
                      currency: 'USD',
                      minimumFractionDigits: 0,
                      maximumFractionDigits: 2
                    }).format(subtotalInCents / 100)}
                  </strong>
                </div>
                <p className="cart-note">Shipping and taxes are not included in this demo.</p>
              </>
            )}
          </section>
        ) : (
          <>
        <section className="hero">
          <div className="hero-copy">
            <p className="eyebrow"><span className="eyebrow-line" /> THE FIELDNOTES SHOP</p>
            <h1>Useful things<br />for the <em>everyday.</em></h1>
            <p className="hero-description">
              A daypack, a notebook, a bottle, and a blanket. Find an item and check its availability.
            </p>
            <a className="hero-cta" href="#collection-title">
              Browse the four items
            </a>
            <div className="hero-note">
              <span className="note-dot" />
              <span>Four products · Live search · Stock status</span>
            </div>
          </div>
          <div className="hero-art" aria-label="Illustration of the Canvas Daypack">
            <div className="art-sun" />
            <div className="hero-product" aria-hidden="true">
              <ProductIllustration name="Canvas Daypack" />
            </div>
            <div className="art-caption">
              <span>PRODUCT / 01</span>
              <span>Everyday carry</span>
            </div>
          </div>
        </section>

        <section className="agent-wrap" aria-labelledby="agent-title">
          <div className="agent-card">
            <div className="agent-intro">
              <div className="agent-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none">
                  <path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.64 5.64l2.12 2.12m8.48 8.48 2.12 2.12m0-12.72-2.12 2.12m-8.48 8.48-2.12 2.12" />
                  <circle cx="12" cy="12" r="4" />
                </svg>
              </div>
              <div>
                <p className="agent-kicker">ASK ABOUT A PRODUCT</p>
                <h2 id="agent-title">Need a quick answer?</h2>
                <p className="agent-subtitle">Ask the local agent to find an item or check its stock.</p>
              </div>
            </div>
            <form onSubmit={runAgent} className="agent-form">
              <label className="sr-only" htmlFor="agent-goal">Ask the local agent</label>
              <input
                id="agent-goal"
                value={goal}
                onChange={(event) => setGoal(event.target.value)}
                placeholder="Try “Is the Canvas Daypack in stock?”"
                disabled={agentRunning}
              />
              <button type="submit" disabled={agentRunning || !goal.trim()}>
                {agentRunning ? 'Checking...' : 'Ask local agent'}
                {!agentRunning && <span aria-hidden="true">↗</span>}
              </button>
            </form>
            {agentMessage && <p className="agent-response success" role="status">{agentMessage}</p>}
            {agentError && <p className="agent-response error" role="alert">{agentError}</p>}
            {!agentMessage && !agentError && (
              <p className="agent-privacy">Local Ollama agent · Product search and stock checks</p>
            )}
          </div>
        </section>

        <section className="collection" aria-labelledby="collection-title">
          <div className="collection-heading">
            <div>
              <p className="eyebrow"><span className="eyebrow-line" /> THE CATALOG</p>
              <h2 id="collection-title">Browse the products.</h2>
              <p className="collection-subtitle">Search by product name or category.</p>
            </div>
            <label className="search-field">
              <span className="sr-only">Search products</span>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
                <circle cx="11" cy="11" r="7" />
                <path d="m16 16 4 4" />
              </svg>
              <input
                id="product-search"
                type="search"
                placeholder="Search products..."
                autoComplete="off"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <span className="search-shortcut" aria-hidden="true">⌕</span>
            </label>
          </div>

          <div className="collection-meta">
            <p id="result-count" aria-live="polite">
              Showing {filteredProducts.length}{' '}
              {filteredProducts.length === 1 ? 'product' : 'products'}
            </p>
            <span>FIELDNOTES / 04 ITEMS</span>
          </div>

          {filteredProducts.length > 0 ? (
            <div id="products" className="product-grid">
              {filteredProducts.map((product, index) => (
                <article
                  className="product-card product group"
                  data-name={product.name.toLowerCase()}
                  key={product.name}
                >
                  <div className="product-art">
                    <span className="product-tag">{product.category}</span>
                    <span className="product-emoji" aria-hidden="true">
                      <ProductIllustration name={product.name} />
                    </span>
                    <span className="product-art-number" aria-hidden="true">FN / 0{index + 1}</span>
                  </div>
                  <div className="product-info">
                    <div className="product-title-row">
                      <div>
                        <p className="product-category">{product.category}</p>
                        <h3>{product.name}</h3>
                      </div>
                      <span className="product-price">{product.price}</span>
                    </div>
                    <div className="product-bottom">
                      <span className={product.stock === 'In stock' ? 'stock stock-available' : 'stock stock-unavailable'}>
                        <span className="stock-dot" />{product.stock}
                      </span>
                      <button
                        className="add-to-cart"
                        type="button"
                        aria-label={`Add ${product.name} to cart`}
                        disabled={product.stock !== 'In stock'}
                        onClick={() => addToCart(product)}
                      >
                        {product.stock === 'In stock' ? 'Add to cart' : 'Out of stock'}
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p id="empty-state" className="empty-state">No products match your search.</p>
          )}
        </section>

        <section className="about-strip" id="about">
          <span className="about-signoff">ABOUT THIS DEMO</span>
          <p>This demo supports product search, stock checks, and a working cart with quantity controls.</p>
        </section>
          </>
        )}
      </main>

      <footer className="site-footer">
        <a className="brand footer-brand" href="#" aria-label="Fieldnotes Supply home">
          <span className="brand-mark" aria-hidden="true">F</span>
          <span>FIELDNOTES<span className="brand-light"> SUPPLY</span></span>
        </a>
        <p>Search the catalog, check stock, or add in-stock products to your cart.</p>
        <span>© {new Date().getFullYear()} FIELDNOTES SUPPLY</span>
      </footer>
    </div>
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function ProductIllustration({ name }: { name: string }) {
  if (name === 'Canvas Daypack') {
    return (
      <svg viewBox="0 0 200 200" fill="none">
        <path d="M68 64V51c0-18 14-32 32-32s32 14 32 32v13" stroke="#304B39" strokeWidth="8" strokeLinecap="round" />
        <path d="M51 67c0-8 7-14 15-14h68c8 0 15 6 15 14l9 93c1 10-7 18-17 18H59c-10 0-18-8-17-18l9-93Z" fill="#75866A" stroke="#304B39" strokeWidth="4" />
        <path d="M69 106c0-8 6-14 14-14h34c8 0 14 6 14 14v36H69v-36Z" fill="#D6C9A6" stroke="#304B39" strokeWidth="4" />
        <path d="M80 119h40M83 146v9m34-9v9" stroke="#304B39" strokeWidth="4" strokeLinecap="round" />
        <path d="M62 65v25m76-25v25" stroke="#D6C9A6" strokeWidth="5" strokeLinecap="round" />
      </svg>
    );
  }
  if (name === 'Field Notebook') {
    return (
      <svg viewBox="0 0 200 200" fill="none">
        <path d="M55 39h87c8 0 14 6 14 14v112H55c-8 0-14-6-14-14V53c0-8 6-14 14-14Z" fill="#C5A978" stroke="#594B38" strokeWidth="4" />
        <path d="M61 39v126c0 8 6 14 14 14m-14-27h95" stroke="#594B38" strokeWidth="4" />
        <path d="M82 75h49m-49 18h49m-49 18h49m-49 18h35" stroke="#F3E9D4" strokeWidth="4" strokeLinecap="round" />
        <path d="M50 54h11m-11 17h11m-11 17h11m-11 17h11m-11 17h11m-11 17h11" stroke="#F3E9D4" strokeWidth="3" />
      </svg>
    );
  }
  if (name === 'Insulated Bottle') {
    return (
      <svg viewBox="0 0 200 200" fill="none">
        <path d="M82 31h36v22l13 16v91c0 10-8 18-18 18H87c-10 0-18-8-18-18V69l13-16V31Z" fill="#8A9B8B" stroke="#344A3B" strokeWidth="4" />
        <path d="M82 31h36v22H82V31Z" fill="#D6D1B9" stroke="#344A3B" strokeWidth="4" />
        <path d="M73 87h54M91 111h18" stroke="#DCE2D6" strokeWidth="4" strokeLinecap="round" />
        <path d="M82 25h36" stroke="#344A3B" strokeWidth="6" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 200 200" fill="none">
      <path d="m43 63 28-22 31 16 28-18 28 24-10 93-31 16-28-14-31 14-25-20 10-89Z" fill="#BD8868" stroke="#684A3A" strokeWidth="4" strokeLinejoin="round" />
      <path d="m71 41 2 103m29-87-1 91m29-109-3 100m31-76-41 17-28-16-29 17-27-18" stroke="#E9C9A8" strokeWidth="4" strokeLinejoin="round" />
      <path d="m53 151 25 20m23-14 28 14m-1-110 29 24" stroke="#684A3A" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
