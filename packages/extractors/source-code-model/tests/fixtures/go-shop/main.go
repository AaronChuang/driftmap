package main

import (
	"database/sql"
	"net/http"

	"github.com/gin-gonic/gin"

	"example.com/shop/health"
	"example.com/shop/orders"
	"example.com/shop/users"
)

func main() {
	db, _ := sql.Open("postgres", "postgres://localhost/shop")
	service := orders.NewService(orders.NewSQLStore(db))

	r := gin.Default()
	v1 := r.Group("/api")
	users.Register(v1.Group("/users"))
	v1.Use(users.AuthMiddleware(true))
	orders.Register(v1.Group("/orders"), service)

	mux := http.NewServeMux()
	health.Register(mux)
	go http.ListenAndServe(":8081", mux)
	_ = r.Run(":8080")
}
