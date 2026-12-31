package repository

import (
	"errors"
	"testing"

	"mtdada/backend/internal/model"
)

func TestBillingSettlementRejectsFixedChargeBeyondAuthorization(t *testing.T) {
	for _, restored := range []bool{false, true} {
		repo, db := newRefundedBillingRecoveryRepository(t)
		status := model.BillingStatusRunning
		if restored {
			status = model.BillingStatusRefunded
		}
		order := model.BillingOrder{ID: "order", UserID: "user", Status: status, BillingMode: "fixed_request", AmountMicrocredits: 10, ChargeLimitSet: true, ChargeLimitMicrocredits: 0}
		if err := db.Create(&order).Error; err != nil {
			t.Fatal(err)
		}
		var err error
		if restored {
			err = repo.RestoreRefundedBillingOrder(order.ID, "")
		} else {
			err = repo.SettleBillingOrder(order.ID, "")
		}
		if !errors.Is(err, ErrBillingChargeLimit) {
			t.Fatalf("zero authorization treated as uncapped: %v", err)
		}
	}
}
