package orders

type Status string

const (
	StatusNew    Status = "new"
	StatusPlaced Status = "placed"
)

type Order struct {
	ID       int64
	Customer string
	Total    float64
	Status   Status
}

type Store interface {
	Find(id int64) (*Order, error)
	Save(order *Order) error
}
