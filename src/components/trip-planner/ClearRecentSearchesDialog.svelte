<script lang="ts">
	import { tick } from 'svelte';
	import { t } from 'svelte-i18n';
	import * as AlertDialog from '$components/ui/alert-dialog';
	import {
		clearRecentSearchesDialog,
		closeClearRecentSearchesDialog
	} from '$stores/clearRecentSearchesDialogStore';

	let returnFocusTo: HTMLElement | null = null;

	function closeDialog() {
		returnFocusTo = closeClearRecentSearchesDialog();
	}

	function confirmClearAll() {
		const { onConfirm } = $clearRecentSearchesDialog;
		closeDialog();
		onConfirm?.();
	}

	// Clearing can remove the button that opened the dialog, so wait for the list
	// to update before choosing where focus goes.
	async function handleCloseAutoFocus(event: Event) {
		event.preventDefault();
		await tick();
		const target = returnFocusTo?.isConnected
			? returnFocusTo
			: document.getElementById('from-location-input');
		target?.focus();
	}
</script>

<AlertDialog.Root
	bind:open={() => $clearRecentSearchesDialog.open,
	(open) => {
		if (!open) closeDialog();
	}}
>
	<AlertDialog.Content onCloseAutoFocus={handleCloseAutoFocus}>
		<AlertDialog.Header>
			<AlertDialog.Title>{$t('trip-planner.clear_recent_searches')}</AlertDialog.Title>
			<AlertDialog.Description>
				{$t('trip-planner.clear_recent_searches_confirmation')}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel size="lg">{$t('trip-planner.cancel')}</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive" size="lg" onclick={confirmClearAll}>
				{$t('search.clear')}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
