package users

import "gorm.io/gorm"

type UserModel struct {
	gorm.Model
	Email string
	Name  string
}

var DB *gorm.DB

func FindOne(email string) (UserModel, error) {
	var user UserModel
	err := DB.Where("email = ?", email).First(&user).Error
	return user, err
}

func Save(user *UserModel) error {
	return DB.Save(user).Error
}
