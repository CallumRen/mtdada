package prompts

import (
	"testing"
)

func TestPromptOperationCatalogContainsProductJobs(t *testing.T) {
	want := []string{
		OperationChapterAssetsExtract,
		OperationStoryboardPlan,
		OperationStoryboardRepair,
		OperationStoryboardFirstFrame,
		OperationStoryboardVideo,
		OperationCharacterExtract,
		OperationCharacterTurnaround,
	}
	got := make(map[string]bool, len(want))
	for _, definition := range defaultPromptDefinitions() {
		got[definition.Operation] = true
	}
	for _, operation := range want {
		if !got[operation] {
			t.Fatalf("prompt catalog missing operation %s", operation)
		}
	}
	if len(got) != len(want) {
		t.Fatalf("prompt catalog size = %d, want %d; update this lock list when adding an operation", len(got), len(want))
	}
}
