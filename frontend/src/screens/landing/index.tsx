import { useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  Calculator,
  CircleDot,
  DraftingCompass,
  Layers2,
  Menu,
  Move,
  PenLine,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import { Brand } from "@/components/Brand";

const capabilities = [
  { icon: Calculator, title: "Math & equations", text: "Write equations, solve expressions, and explore mathematical relationships." },
  { icon: PenLine, title: "Visual understanding", text: "Sketch objects, symbols, and scenes. Get a clear explanation of what you drew." },
  { icon: Layers2, title: "Diagram analysis", text: "Interpret labels, arrows, dimensions, and visual relationships." },
  { icon: CircleDot, title: "Physics & geometry", text: "Explore geometry and physics problems through visual reasoning." },
  { icon: DraftingCompass, title: "Clear explanations", text: "Understand the reasoning behind an answer in plain language." },
  { icon: Move, title: "An open workspace", text: "Draw, calculate, and arrange results around your canvas." },
];

export default function Landing() {
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = () => setMenuOpen(false);

  return (
    <main className="landing-page" id="top">
      <header className="landing-nav">
        <a className="brand-home" href="#top" aria-label="DoodleMath home" onClick={closeMenu}><Brand /></a>
        <button
          className="mobile-menu-toggle"
          type="button"
          aria-label={menuOpen ? "Close navigation" : "Open navigation"}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >{menuOpen ? <X size={19} /> : <Menu size={19} />}</button>
        <nav className={menuOpen ? "is-open" : ""} aria-label="Main navigation">
          <a href="#capabilities" onClick={closeMenu}>Capabilities</a>
          <a href="#how-it-works" onClick={closeMenu}>How it works</a>
          <Link className="nav-cta" to="/workspace" onClick={closeMenu}>Open workspace <ArrowRight size={15} /></Link>
        </nav>
      </header>

      <section className="hero">
        <div className="hero-copy">
          <div className="hero-kicker"><span className="kicker-rule" />Ideas take shape here</div>
          <h1>Think it.<br /><em>Sketch it through.</em></h1>
          <p>Put equations, diagrams, and half-formed ideas on one open canvas. DoodleMath helps you read what's there and work out what comes next.</p>
          <div className="hero-actions">
            <Link className="button-primary" to="/workspace">Open workspace <ArrowRight size={17} /></Link>
            <a className="button-quiet" href="#capabilities">See what it can do <ArrowDown size={15} /></a>
          </div>
          <div className="hero-note"><span className="note-line" />Made for ideas that start as a sketch</div>
        </div>

        <div className="preview-wrap" aria-label="DoodleMath workspace preview">
          <div className="preview-window">
            <div className="preview-top"><span className="preview-brand"><Brand compact /> <b>DoodleMath</b></span><div className="preview-doc-actions"><span className="preview-doc">Untitled canvas</span><span className="preview-run">Run <ArrowRight size={12} /></span></div></div>
            <div className="preview-board">
              <div className="preview-equation">x<sup>2</sup> + 5x + 6 = 0</div>
              <div className="preview-sketch"><svg viewBox="0 0 180 120" role="img" aria-label="A hand drawn triangle"><path d="M30 98 L85 20 L151 98 Z M30 98 L30 86 M151 98 L139 98" /></svg></div>
              <div className="preview-card"><span className="preview-tag">MATH RESULT</span><strong>x = -2, -3</strong><small>Factoring gives (x + 2)(x + 3) = 0.</small></div>
              <div className="preview-palette"><span className="preview-tool" /><i /><i /><i /><i /><b>Run analysis</b></div>
            </div>
          </div>
          <div className="preview-caption">A glimpse of the workspace <span>01 / DOODLEMATH</span></div>
        </div>
      </section>

      <section className="capabilities section-shell" id="capabilities">
        <div className="section-heading"><span className="eyebrow">A CANVAS FOR DIFFERENT KINDS OF THINKING</span><h2>Start anywhere.<br />Follow the idea.</h2><p>From a quick calculation to a diagram with a few unknowns, keep your thinking in one place.</p></div>
        <div className="capability-grid">{capabilities.map(({ icon: Icon, title, text }, i) => <article className="capability" key={title}><span className="capability-index">0{i + 1}</span><Icon size={20} strokeWidth={1.6} /><h3>{title}</h3><p>{text}</p></article>)}</div>
      </section>

      <section className="how-section" id="how-it-works"><div className="section-shell"><span className="eyebrow">A SMALL, USEFUL LOOP</span><h2>Put it down. See it differently.</h2><div className="steps"><article><span>01</span><h3>Draw</h3><p>Sketch an idea, equation, or diagram in your own shorthand.</p></article><article><span>02</span><h3>Make sense of it</h3><p>DoodleMath reads the marks, labels, and relationships you draw.</p></article><article><span>03</span><h3>Keep thinking</h3><p>Get an explanation or calculation, then arrange it around your canvas.</p></article></div></div></section>

      <section className="examples section-shell"><div className="example-intro"><span className="eyebrow">A FEW PLACES TO BEGIN</span><h2>Whatever's on your mind.</h2><p>Try a line of algebra, a quick sketch, or a diagram with a question attached.</p></div><div className="example-list"><span><i>01</i><b>3x + 7 = 22</b><small>ALGEBRA</small></span><span><i>02</i><b>A ball in flight</b><small>VISUAL</small></span><span><i>03</i><b>A triangle with two sides</b><small>GEOMETRY</small></span><span><i>04</i><b>A car, a tree, 100 m</b><small>PHYSICS</small></span></div></section>

      <section className="closing-cta"><span className="eyebrow">YOUR NEXT IDEA CAN START HERE</span><h2>Give the thought<br />some room.</h2><p>Open a canvas and see where the sketch takes you.</p><Link className="button-primary" to="/workspace">Start drawing <ArrowRight size={17} /></Link></section>
      <footer className="landing-footer"><a className="brand-home" href="#top"><Brand /></a><span>A place to think with your hands.</span><small>{"\u00a9"} {new Date().getFullYear()} DoodleMath</small></footer>
    </main>
  );
}
