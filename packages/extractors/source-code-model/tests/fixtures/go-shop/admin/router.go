package admin

import (
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/jmoiron/sqlx"
)

type Report struct {
	Day   string  `db:"day"`
	Total float64 `db:"total"`
}

type handler struct {
	db *sqlx.DB
}

func Router(db *sqlx.DB) http.Handler {
	h := &handler{db: db}
	r := chi.NewRouter()
	r.Route("/admin", func(r chi.Router) {
		r.Get("/reports", h.reports)
		r.Mount("/daily", dailyRouter(h))
	})
	return r
}

func dailyRouter(h *handler) chi.Router {
	r := chi.NewRouter()
	r.Get("/", h.daily)
	return r
}

func (h *handler) reports(w http.ResponseWriter, r *http.Request) {
	var reports []Report
	_ = h.db.Select(&reports, "SELECT day, total FROM daily_totals ORDER BY day")
}

func (h *handler) daily(w http.ResponseWriter, r *http.Request) {
	var report Report
	_ = h.db.Get(&report, "SELECT day, total FROM daily_totals WHERE day = $1", r.URL.Query().Get("day"))
}
