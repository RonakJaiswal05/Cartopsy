import { StrictMode, lazy, Suspense, Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Link, Route, Switch } from 'wouter';
import '@fontsource-variable/archivo/wdth.css';
import './app.css';
import { Shell, Waiting } from './ui.tsx';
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
  override render() { return this.state.error ? <Shell band={<h1>This page broke</h1>}><p>{this.state.error.message}</p><p><a href={location.pathname}>Load it again</a> or <a href="/">go to the start</a>.</p></Shell> : this.props.children; }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode><Boundary><Suspense fallback={<Shell><Waiting /></Shell>}>
    <Switch>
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
      <Route><Shell band={<><h1>Nothing here</h1><p className="lead">That address does not lead anywhere.</p><p><Link className="btn" href="/">Go to the start</Link></p></>} /></Route>
    </Switch>
  </Suspense></Boundary></StrictMode>,
);
