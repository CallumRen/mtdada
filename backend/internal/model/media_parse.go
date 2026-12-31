package model

import "time"

type MediaParseLog struct {
	ID         string    `gorm:"primaryKey;size:36" json:"id"`
	UserID     string    `gorm:"size:36;uniqueIndex:idx_parse_request;index:idx_parse_user_time" json:"userId"`
	RequestKey string    `gorm:"size:64;uniqueIndex:idx_parse_request" json:"-"`
	Platform   string    `gorm:"size:48" json:"platform"`
	Status     string    `gorm:"size:16;index:idx_parse_state_time" json:"status"`
	Media      string    `gorm:"size:128" json:"media"`
	Failure    string    `gorm:"size:256" json:"failure"`
	ElapsedMs  int64     `json:"elapsedMs"`
	CreatedAt  time.Time `gorm:"index;index:idx_parse_user_time;index:idx_parse_state_time" json:"createdAt"`
}
