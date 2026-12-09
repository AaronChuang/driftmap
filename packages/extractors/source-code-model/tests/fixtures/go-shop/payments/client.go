package payments

import (
	"fmt"
	"net/http"
	"strings"
)

const baseURL = "https://payments.example.com"

type Client struct {
	http *http.Client
}

func NewClient() *Client {
	return &Client{http: &http.Client{}}
}

func (c *Client) Charge(amount float64) error {
	req, err := http.NewRequest(http.MethodPost, baseURL+"/charges", strings.NewReader(fmt.Sprint(amount)))
	if err != nil {
		return err
	}
	_, err = c.http.Do(req)
	return err
}
