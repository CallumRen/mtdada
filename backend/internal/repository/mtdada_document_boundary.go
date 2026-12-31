package repository

import "errors"

var ErrCreationConflict = errors.New("数据已被更新，请刷新后重试")
