package app

import "encoding/json"

func requestAsMap(value interface{}) (map[string]interface{}, error) {
	data, err := json.Marshal(value)
	if err != nil {
		return nil, err
	}
	result := make(map[string]interface{})
	if err := json.Unmarshal(data, &result); err != nil {
		return nil, err
	}
	return result, nil
}

type seedanceVideosRequest struct {
	Model              string   `json:"model"`
	Prompt             string   `json:"prompt"`
	AspectRatio        string   `json:"aspect_ratio"`
	Duration           int      `json:"duration"`
	GenerateAudio      *bool    `json:"generate_audio,omitempty"`
	ImageURL           string   `json:"image_url,omitempty"`
	ReferenceImageURLs []string `json:"reference_image_urls,omitempty"`
	ImageURLs          []string `json:"image_urls,omitempty"`
	ReferenceVideos    []string `json:"reference_videos,omitempty"`
	ReferenceAudios    []string `json:"reference_audios,omitempty"`
}

type seedanceAgentPlanRequest struct {
	Model         string                   `json:"model"`
	Content       []map[string]interface{} `json:"content"`
	Ratio         string                   `json:"ratio"`
	Resolution    string                   `json:"resolution"`
	Duration      int                      `json:"duration"`
	GenerateAudio *bool                    `json:"generate_audio,omitempty"`
	Watermark     *bool                    `json:"watermark,omitempty"`
}
