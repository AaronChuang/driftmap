package orders

import "database/sql"

const ordersTable = "orders"

type sqlStore struct {
	db *sql.DB
}

func NewSQLStore(db *sql.DB) Store {
	return &sqlStore{db: db}
}

func (s *sqlStore) Find(id int64) (*Order, error) {
	row := s.db.QueryRow("SELECT id, customer, total, status FROM "+ordersTable+" WHERE id = $1", id)
	var order Order
	err := row.Scan(&order.ID, &order.Customer, &order.Total, &order.Status)
	return &order, err
}

func (s *sqlStore) Save(order *Order) error {
	_, err := s.db.Exec("INSERT INTO orders (customer, total, status) VALUES ($1, $2, $3)", order.Customer, order.Total, order.Status)
	return err
}
