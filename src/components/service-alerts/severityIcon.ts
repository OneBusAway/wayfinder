import { Info, TriangleAlert } from '@lucide/svelte';
import type { NormalizedSeverity } from './serviceAlertsHelper';

export const SEVERITY_ICON = {
	severe: { icon: TriangleAlert, color: 'text-destructive' },
	warning: { icon: TriangleAlert, color: 'text-amber-700 dark:text-amber-200' },
	info: { icon: Info, color: 'text-muted-foreground' }
} satisfies Record<NormalizedSeverity, { icon: typeof Info; color: string }>;
