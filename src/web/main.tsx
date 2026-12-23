import { StrictMode, lazy, Suspense, Component, type CSSProperties, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Link, Route, Router, Switch } from 'wouter';
import './design/index.css';
import './legacy.css';
import './shell.css';
import './pages.css';
import { startFx } from './design/fx.js';
import { Problem, Shell, Waiting } from './ui.tsx';
import { answerFromFiles, DEMO_PAGE, ROUTER_BASE, STATIC } from './static.ts';
import Home from './Home.tsx';
import { Need } from './Gate.tsx';

import Text from './Text.tsx';
import Faq from './Faq.tsx';
const Report = lazy(() => import('./Report.tsx'));
const Compare = lazy(() => import('./Compare.tsx'));
const Versus = lazy(() => import('./Versus.tsx'));
const StudioPage = lazy(() => import('./StudioPage.tsx'));
const Tests = lazy(() => import('./Tests.tsx'));
const TestDetail = lazy(() => import('./TestDetail.tsx'));
const Checks = lazy(() => import('./Checks.tsx'));
const Plans = lazy(() => import('./Plans.tsx'));
const PlansDone = lazy(() => import('./PlansDone.tsx'));
const Sales = lazy(() => import('./Sales.tsx'));
const Clients = lazy(() => import('./Clients.tsx'));
const Watching = lazy(() => import('./Watching.tsx'));
const Portal = lazy(() => import('./Portal.tsx'));
const ClientReport = lazy(() => import('./ClientReport.tsx'));

class Boundary extends Component<{ children: ReactNode }, { error?: Error }> {
  override state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) { return { error }; }
  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <Shell bare cta={false}><div className="frame oops">
        <span className="sticker sticker--hot" style={{ '--tilt': '-4deg' } as CSSProperties}><b>We dropped something</b></span>
        <h1>This page broke</h1>
        <div className="code"><header><span>What it said</span></header><pre><code>{this.state.error.message}</code></pre></div>
        <p className="row"><a className="btn" href={location.pathname}>Load it again</a><a className="btn btn--quiet" href={`${ROUTER_BASE}/`}>Go to the start</a></p>
      </div></Shell>
    );
  }
}

/** No such page. */
function Missing() {
  return (
    <Shell bare cta={false}><div className="frame oops">
      <p className="oops__code" aria-hidden="true">404</p>
      <span className="sticker sticker--hot" style={{ '--tilt': '-4deg' } as CSSProperties} data-fx="slap"><b>Nothing on this shelf</b></span>
      <h1>Nothing here</h1>
      <p className="lead">That address does not lead anywhere.</p>
      <p><Link className="btn" href="/">Go to the start</Link></p>
    </div></Shell>
  );
}

if (STATIC) answerFromFiles();
startFx();
createRoot(document.getElementById('root')!).render(
  <StrictMode><Boundary><Suspense fallback={<Shell><Waiting /></Shell>}>
    <Router base={ROUTER_BASE}><Switch>
      <Route path="/"><Home /></Route>
      <Route path="/i/:id">{(p) => <Report key={p.id} id={p.id} />}</Route>
      <Route path="/compare/:a/:b">{(p) => <Compare key={p.a + p.b} a={p.a} b={p.b} />}</Route>
      <Route path="/versus/:a/:b">{(p) => <Versus key={p.a + p.b} a={p.a} b={p.b} />}</Route>
      <Route path="/versus"><Versus /></Route>
      <Route path="/studio/:section?">{(p) => <Need feature="studio"><StudioPage section={p.section} /></Need>}</Route>
      <Route path="/tests"><Need feature="tests"><Tests /></Need></Route>
      <Route path="/tests/:key">{(p) => <Need feature="tests"><TestDetail key={p.key} id={p.key} /></Need>}</Route>
      <Route path="/checks"><Checks /></Route>
      <Route path="/plans"><Plans /></Route>
      <Route path="/plans/done"><PlansDone /></Route>
      <Route path="/sales"><Sales /></Route>
      <Route path="/clients"><Clients /></Route>
      <Route path="/watching"><Watching /></Route>
      <Route path="/c/:token">{(p) => <Portal token={p.token} />}</Route>
      <Route path="/r/:token">{(p) => <ClientReport token={p.token} />}</Route>
      <Route path="/faq"><Faq /></Route>
      <Route path="/how-it-works"><Text slug="how-it-works" /></Route>
      <Route path="/privacy"><Text slug="privacy" /></Route>
      <Route path="/terms"><Text slug="terms" /></Route>
      <Route path="/refunds"><Text slug="refunds" /></Route>
      <Route path="/contact"><Text slug="contact" /></Route>
      {STATIC && <Route path="/login"><Shell band={<h1>Log in</h1>}><Problem>{DEMO_PAGE}</Problem></Shell></Route>}
      <Route><Missing /></Route>
    </Switch></Router>
  </Suspense></Boundary></StrictMode>,
);
