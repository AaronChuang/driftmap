package health

import "net/http"

func Register(mux *http.ServeMux) {
	mux.HandleFunc("GET /healthz", check)
}

func check(w http.ResponseWriter, r *http.Request) {
	resp, err := http.Get("https://status.example.com/ping")
	if err != nil {
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	defer resp.Body.Close()
	w.WriteHeader(http.StatusOK)
}
