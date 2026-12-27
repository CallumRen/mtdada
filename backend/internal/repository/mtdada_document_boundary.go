package repository

import (
	"encoding/json"
	"errors"

	"mtdada/backend/internal/model"
	mtdadadoc "mtdada/backend/internal/mtdada/document"
)

func canonicalizeCreationMtdadaBaseline(run *model.CreationRun) error {
	canonical, changed, err := mtdadadoc.Canonicalize([]byte(run.ApprovedMtdadaJSON))
	if err != nil {
		return err
	}
	if changed {
		run.ApprovedMtdadaJSON = string(canonical)
	}
	return nil
}

func canonicalizeMtdadaUndoSnapshot(mutation *model.CloudAgentMtdadaMutation) error {
	canonical, changed, err := mtdadadoc.Canonicalize([]byte(mutation.BeforeJSON))
	if err != nil || !changed {
		return err
	}
	var before, after map[string]any
	if err := json.Unmarshal([]byte(mutation.BeforeJSON), &before); err != nil {
		return err
	}
	if mtdadadoc.SnapshotHash(before) != mutation.BeforeSnapshotHash {
		return errors.New("Agent 撤销快照哈希不匹配")
	}
	if err := json.Unmarshal(canonical, &after); err != nil {
		return err
	}
	mutation.BeforeJSON = string(canonical)
	mutation.BeforeSnapshotHash = mtdadadoc.SnapshotHash(after)
	// New writes must originate from canonical documents. An incoming old
	// preimage alone cannot prove the canonical postimage's undo hash.
	if mutation.Status == "applied" {
		mutation.Status = "not_undoable"
	}
	return nil
}
