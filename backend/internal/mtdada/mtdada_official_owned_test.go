package mtdada

import (
	"encoding/json"
	"mtdada/backend/internal/model"
	"testing"
)

func TestOwnedOfficialResourceRequiresPublishedOrRetainedReference(t *testing.T) {
	svc := newMtdadaOperationTestService(t)
	for _, v := range []any{&model.Resource{ID: "resource", UserID: "user", Status: model.ResourceStatusReady}, &model.OfficialAsset{ID: "official", ResourceID: "resource", Status: model.OfficialAssetStatusPublished}} {
		if err := svc.repo.Create(v); err != nil {
			t.Fatal(err)
		}
	}
	payload := json.RawMessage(`{"id":"mtdada","nodes":[{"id":"n","type":"image","metadata":{"storageKey":"resource:resource"}}]}`)
	if err := svc.ValidateMtdadaMediaAssets("user", payload); err != nil {
		t.Fatalf("published official reference rejected: %v", err)
	}
	if err := svc.repo.Delete(&model.OfficialAsset{}, "id = ?", "official"); err != nil {
		t.Fatal(err)
	}
	if err := svc.ValidateMtdadaMediaAssets("user", payload); err == nil {
		t.Fatal("unpublished personal resource without asset was accepted")
	}
}
