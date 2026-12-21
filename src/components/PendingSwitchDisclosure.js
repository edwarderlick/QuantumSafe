import React from 'react';

/** Native disclosure keeps replacement controls reachable without competing with pending status. */
export default function PendingSwitchDisclosure({ pending, scope, children }) {
  if (!pending) return React.createElement(React.Fragment, null, children);
  return React.createElement('details', { className: 'disclosure pending-switch-replacement', key: scope },
    React.createElement('summary', null, 'Replace pending switch with another validator'),
    React.createElement('div', { className: 'disclosure-body' },
      React.createElement('p', { className: 'text-muted' }, 'Proposing another switch replaces the pending switch and starts a new 24-hour wait.'),
      children));
}
