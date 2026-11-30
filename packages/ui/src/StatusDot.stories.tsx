import {StatusDot} from '#/StatusDot.tsx';

export default {title: 'UI/StatusDot', parameters: {controls: {disable: true}}};

export const Accent = {render: () => <StatusDot tone="accent" label="Saved" />};
export const Warning = {render: () => <StatusDot tone="warning" label="Changed" />};
export const Muted = {render: () => <StatusDot tone="muted" label="Unavailable" />};
export const Decorative = {render: () => <StatusDot />};
