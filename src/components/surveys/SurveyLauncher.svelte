<script lang="ts">
	import { t } from 'svelte-i18n';
	import { Button } from '$components/ui/button';
	import { showSurveyModal, surveyStore } from '$stores/surveyStore';
</script>

{#if $surveyStore?.show_on_map}
	<div class="rounded-[10px] bg-muted p-3.5">
		<p class="text-sm text-muted-foreground">{$t('survey.new')}</p>
		<h2 class="text-base leading-snug font-semibold">{$surveyStore.name}</h2>
		<p class="mt-1 text-sm text-muted-foreground">
			{$surveyStore.questions[0].content.label_text}
		</p>
		<Button onclick={() => showSurveyModal.set(true)} class="mt-3" size="lg" variant="outline">
			{$t('survey.take')}
		</Button>
	</div>
{/if}
