package model

import "time"

// EmailLog 记录每次系统邮件投递结果；不保存正文和验证码，失败原因已脱敏。
type EmailLog struct {
	ID         string    `json:"id" gorm:"primaryKey;size:36"`
	UserID     string    `json:"userId" gorm:"size:36;index"`
	Purpose    string    `json:"purpose" gorm:"size:32;index"`
	Recipient  string    `json:"recipient" gorm:"size:160;index"`
	Subject    string    `json:"subject" gorm:"size:200"`
	Status     string    `json:"status" gorm:"size:16;index"`
	Stage      string    `json:"stage" gorm:"size:32"`
	Reason     string    `json:"reason" gorm:"size:500"`
	SMTPHost   string    `json:"smtpHost" gorm:"size:160"`
	DurationMS int64     `json:"durationMs"`
	CreatedAt  time.Time `json:"createdAt" gorm:"index"`
}
