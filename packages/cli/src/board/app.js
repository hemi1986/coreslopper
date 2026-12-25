// The board's shell: routes, the navigation (nav.js), and the user's refresh.
//   #/               production overview      #/calendar               release calendar
//   #/projects       the project list
//   #/p/<slug>       a project's production   #/p/<slug>/release[/<platform>[/<event>]]
//   #/p/<slug>/review[/<render>]             the review player
//   #/p/<slug>/contact-sheet[/<shot>]        the contact sheet, with a shot's modal
//   #/p/<slug>/doc/<path>                    a project document (brief, treatment, …)
//   #/p/<slug>/agent  #/s/<slug>/agent       the Agent tab: reports, past questions, sessions
//   #/p/<slug>/models  #/s/<slug>/models  #/models   the models of a project, a series, and the workspace's defaults
//   #/s/<slug>       a series                #/new[/video|series|episode|meme[/<slug>]]  the wizard
//   #/new/character[/<id>]                   the wizard for a library character
//   #/new/set[/<id>]                         the wizard for a library set
//   #/new/sound[/<id>]                       the wizard for a library sound
//   #/characters[?…]  the character list     #/characters/<id>  one library character
//   #/sets[?…]        the set list           #/sets/<id>        one library set
//   #/sounds[?…]      the sound list         #/sounds/<id>      one library sound
//   #/guide[/<doc>]                          the board guide, or another page of docs/
// Every project and series view has the agent panel (agent.js) at its right edge.
import { api, decodedHash, go, loading } from './lib.js';
import { renderNav, viewBusy } from './nav.js';
import { wireLive } from './live.js';
import { gpuStatus, loadGpu } from './gpu.js';
import { agentSummary, loadAgentSummary, onAgentChange, showAgentPanel } from './agent.js';
import { PROJECTS_ROUTE, showProjects } from './projects.js';
import { showDocument, showProduction } from './production.js';
import { onReleaseChange, showCalendar, showRelease } from './release.js';
import { showModelSettings } from './model-settings.js';
import { showReview } from './review.js';
import { showAgentTab } from './agent-tab.js';
import { openShot, sheetShown, showContactSheet } from './contact-sheet.js';
import { showWizard } from './wizard.js';
import { showCharacterWizard } from './character-wizard.js';
import { showSetWizard } from './set-wizard.js';
import { showSoundWizard } from './sound-wizard.js';
import { CHARACTERS_ROUTE, showCharacters } from './characters.js';
import { SETS_ROUTE, showSets } from './sets.js';
import { SOUNDS_ROUTE, showSounds } from './sounds.js';
import { showGuide } from './guide.js';

const SHEET_ROUTE = /^#\/p\/([a-z0-9-]+)\/contact-sheet(?:\/([^/]+))?\/?$/;
let active = 'overview';
let kept = false;
// Whether the live channel is lost; the top bar says so (G12).
let liveLost = false;

// The navigation's entries are fixed (ADR 0058), so reloading it redraws the bar; the views load their own data.
// The vast GPU chip's status is read on the first load and on Refresh only (G11), never on a route change; what waits
// for the user (the Agent chip) is read there too, and again when the live channel says a question came or went
// (`'agent'`, G12). A route change draws the bar from what they read.
function loadNav(withStatus) {
  const draw = function () { renderNav(document.getElementById('nav'), active, kept, refresh, gpuStatus(), agentSummary(), liveLost); };
  if (withStatus === 'agent') return loadAgentSummary().then(draw);
  if (!withStatus) { draw(); return Promise.resolve(); }
  return Promise.all([loadGpu(), loadAgentSummary()]).then(draw);
}

// The agent panel at the right edge of a project's and a series' views (G13); it lives beside main, so the views
// never clear it, and a refresh keeps it like a view while a medium in it plays or a field in it is edited.
const panel = document.getElementById('agent');

// `quiet`: a live update draws the view again (ADR 0069): no spinner and no "loading" announcement, the old view stays
// until the new one replaces it; 'now' when the user clicked the notice, so the view is drawn even while they are busy.
// Returns the view's promise. `navigated`: the address changed under a drawn view; a shot's modal then opens and closes over the contact sheet on
// screen instead of drawing the tab again, and the agent panel of the same project stays as it is. The first load and
// a refresh draw the view and the panel; `keepPanel` keeps a busy panel on a refresh. "View kept" is about the main
// view only.
function route(navigated, keepPanel, quiet) {
  kept = false;
  const hash = decodedHash(location.hash || '#/');
  let match, view;
  if (navigated === true && (match = SHEET_ROUTE.exec(hash)) && sheetShown(match[1])) {
    openShot(match[1], match[2]);
    return;
  }
  if ((match = /^#\/new\/character(?:\/([a-z0-9][a-z0-9_-]*))?\/?$/.exec(hash))) { active = 'new'; view = showCharacterWizard(match[1]); }
  else if ((match = /^#\/new\/set(?:\/([a-z0-9][a-z0-9_-]*))?\/?$/.exec(hash))) { active = 'new'; view = showSetWizard(match[1]); }
  else if ((match = /^#\/new\/sound(?:\/([a-z0-9][a-z0-9_-]*))?\/?$/.exec(hash))) { active = 'new'; view = showSoundWizard(match[1]); }
  else if ((match = /^#\/new(?:\/(video|series|episode|meme)(?:\/([a-z0-9-]+))?)?\/?$/.exec(hash))) { active = 'new'; view = showWizard(match[1], match[2]); }
  else if (PROJECTS_ROUTE.test(hash)) { active = 'projects'; view = showProjects(); }
  else if (hash === '#/calendar') { active = 'calendar'; view = showCalendar(); }
  else if ((match = /^#\/guide(?:\/([a-z][a-z0-9-]*(?:\.de)?))?\/?$/.exec(hash))) { active = 'guide'; view = showGuide(match[1]); }
  else if (CHARACTERS_ROUTE.test(hash)) { active = 'characters'; view = showCharacters(); }
  else if ((match = /^#\/characters\/([a-z0-9][a-z0-9_-]*)\/?$/.exec(hash))) { active = 'characters'; view = showCharacters(match[1]); }
  else if (SETS_ROUTE.test(hash)) { active = 'sets'; view = showSets(); }
  else if ((match = /^#\/sets\/([a-z0-9][a-z0-9_-]*)\/?$/.exec(hash))) { active = 'sets'; view = showSets(match[1]); }
  else if (SOUNDS_ROUTE.test(hash)) { active = 'sounds'; view = showSounds(); }
  else if ((match = /^#\/sounds\/([a-z0-9][a-z0-9_-]*)\/?$/.exec(hash))) { active = 'sounds'; view = showSounds(match[1]); }
  else if ((match = /^#\/p\/([a-z0-9-]+)\/release(?:\/([a-z]+))?(?:\/(.+))?$/.exec(hash))) { active = 'release:' + match[1]; view = showRelease(match[1], match[2], match[3]); }
  else if ((match = /^#\/p\/([a-z0-9-]+)\/doc\/(.+)$/.exec(hash))) { active = 'document:' + match[1]; view = showDocument(match[1], match[2]); }
  else if ((match = SHEET_ROUTE.exec(hash))) { active = 'project:' + match[1]; view = showContactSheet(match[1], match[2]); }
  else if ((match = /^#\/p\/([a-z0-9-]+)\/review(?:\/(.+))?$/.exec(hash))) { active = 'review:' + match[1]; view = showReview(match[1], match[2], quiet); }
  else if ((match = /^#\/p\/([a-z0-9-]+)\/agent\/?$/.exec(hash))) { active = 'agent:' + match[1]; view = showAgentTab('project', match[1]); }
  else if ((match = /^#\/s\/([a-z0-9-]+)\/agent\/?$/.exec(hash))) { active = 'series-agent:' + match[1]; view = showAgentTab('series', match[1]); }
  else if (/^#\/models\/?$/.test(hash)) { active = 'default-models'; view = showModelSettings('workspace'); }
  else if ((match = /^#\/p\/([a-z0-9-]+)\/models\/?$/.exec(hash))) { active = 'project-models:' + match[1]; view = showModelSettings('project', match[1]); }
  else if ((match = /^#\/s\/([a-z0-9-]+)\/models\/?$/.exec(hash))) { active = 'series-models:' + match[1]; view = showModelSettings('series', match[1]); }
  else if ((match = /^#\/p\/([a-z0-9-]+)\/([a-z]+)$/.exec(hash))) { go('#/p/' + match[1] + '/release/' + match[2]); return; } // the release board's old links
  else if ((match = /^#\/p\/([a-z0-9-]+)\/?$/.exec(hash))) { active = 'project:' + match[1]; view = showProduction(active); }
  else if ((match = /^#\/s\/([a-z0-9-]+)\/?$/.exec(hash))) { active = 'series:' + match[1]; view = showProduction(active); }
  else { active = 'overview'; view = showProduction('overview'); }
  if (!quiet) loading(view);
  const redrawPanel = !(navigated === true || keepPanel === true);
  live.routed(redrawPanel);
  showAgentPanel(panel, active, redrawPanel);
  loadNav();
  return view;
}

onReleaseChange(loadNav);
onAgentChange(loadNav);
window.addEventListener('hashchange', function () { route(true); });
api('/api/channel').then(function (channel) {
  if (channel.motto) { document.getElementById('motto').textContent = channel.motto; document.body.classList.add('has-motto'); }
}).catch(function () {});

// The pipeline runs elsewhere (Claude Code, the queue, renders). The board tells the page what changed over one live
// channel and the page reloads what it shows (live.js, G12); it never polls. Refresh stays: it reloads the navigation
// and the current view, but keeps a view with a playing video or audio or an edited field, so it never restarts the
// media or discards what the user typed. A live update treats a view the same way: it leaves it alone, and the notice
// "New data · Refresh" reloads it on a click or once the user is done.
const main = document.getElementById('main');
const live = wireLive({
  active: function () { return active; },
  main: main,
  panel: panel,
  mainNotice: document.getElementById('live-notice'),
  reloadMain: function (now) { return route(false, true, now ? 'now' : true); },
  reloadNav: function () { return loadNav('agent'); },
  lost: function (isLost) { liveLost = isLost; loadNav(); },
});

function refresh() {
  const panelBusy = viewBusy(panel);
  if (viewBusy(main)) {
    kept = true;
    if (!panelBusy) showAgentPanel(panel, active, true);
    loadNav(true);
    return;
  }
  // The board reads every folder again before it answers, also those on a slow media drive.
  loading(api('/api/refresh').catch(function () {}).then(function () { return loadNav(true); }).then(function () { route(false, panelBusy); }));
}

loading(loadNav(true).then(route));
