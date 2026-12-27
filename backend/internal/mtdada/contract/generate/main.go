package main

import (
	"os"
	"path/filepath"

	"mtdada/backend/internal/mtdada/contract"
)

func main() {
	path := filepath.Join("..", "..", "..", "..", "web", "src", "lib", "mtdada", "generation-contract.generated.ts")
	if err := os.WriteFile(path, []byte(contract.TypeScriptDeclaration()), 0644); err != nil {
		panic(err)
	}
}
