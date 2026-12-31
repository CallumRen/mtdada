package app

import "strings"

func appendStoryboardContinuity(prompt, previousExit string) string {
	previousExit = strings.TrimSpace(previousExit)
	if previousExit == "" || strings.TrimSpace(prompt) == "" {
		return prompt
	}
	block := "承接上镜：" + previousExit
	if strings.Contains("\n"+prompt+"\n", "\n"+block+"\n") {
		return prompt
	}
	return prompt + "\n" + block
}
