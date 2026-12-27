package repository

type mtdadaChange struct{ userID, mtdadaID string }

// Transaction descendants collect invalidations until the outer commit succeeds.
func (r *Repository) WithMtdadaChangeNotifier(notify func(string, string)) *Repository {
	copy := *r
	copy.mtdadaChangeNotifier = notify
	return &copy
}

func (r *Repository) mtdadaChanged(userID, mtdadaID string) {
	if r.mtdadaChangeNotifier == nil {
		return
	}
	if r.mtdadaChanges != nil {
		r.mtdadaChanges[mtdadaChange{userID, mtdadaID}] = struct{}{}
		return
	}
	r.mtdadaChangeNotifier(userID, mtdadaID)
}
