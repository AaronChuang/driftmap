package users

import "github.com/gin-gonic/gin"

func Register(router *gin.RouterGroup) {
	router.POST("/login", Login)
	router.GET("/:email", Retrieve)
}

func AuthMiddleware(required bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		user, _ := FindOne(c.GetHeader("X-User"))
		c.Set("user", user)
	}
}

func Login(c *gin.Context) {
	user, err := FindOne(c.PostForm("email"))
	if err != nil {
		c.AbortWithStatus(401)
		return
	}
	user.Name = c.PostForm("name")
	_ = Save(&user)
}

func Retrieve(c *gin.Context) {
	user, _ := FindOne(c.Param("email"))
	c.JSON(200, user)
}
