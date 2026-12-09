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

// Probes run each registered check: a function passed on as a value.
var probes = map[string]func() bool{}

func init() {
	probes["disk"] = diskFree
}

func diskFree() bool {
	return true
}
