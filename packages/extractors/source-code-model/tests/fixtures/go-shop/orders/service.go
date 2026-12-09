package orders

import "example.com/shop/payments"

type Service struct {
	store    Store
	payments *payments.Client
}

func NewService(store Store) *Service {
	return &Service{store: store, payments: payments.NewClient()}
}

func (s *Service) Place(order *Order) error {
	order.Status = StatusPlaced
	if err := s.payments.Charge(order.Total); err != nil {
		return err
	}
	return s.store.Save(order)
}

func (s *Service) Get(id int64) (*Order, error) {
	return s.store.Find(id)
}
