package com.example.budget_calculator;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.SerializationFeature;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;

@RestController
@RequestMapping("/api/budget")
@CrossOrigin(origins = "*")
public class BudgetController {

    private final ObjectMapper objectMapper;
    private final Path storagePath;

    public BudgetController(@Value("${budget.storage.file:budget-data.json}") String storageFile) {
        this.objectMapper = JsonMapper.builder()
                .enable(SerializationFeature.INDENT_OUTPUT)
                .build();
        this.storagePath = Path.of(storageFile).toAbsolutePath();
    }

    @GetMapping
    public ResponseEntity<?> getBudget() {
        try {
            if (!Files.exists(storagePath)) {
                return ResponseEntity.noContent().build();
            }
            String json = Files.readString(storagePath);
            JsonNode node = objectMapper.readTree(json);
            return ResponseEntity.ok(node);
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", "讀取 budget-data.json 失敗: " + e.getMessage()));
        }
    }

    @PostMapping
    public ResponseEntity<?> saveBudget(@RequestBody JsonNode payload) {
        try {
            if (storagePath.getParent() != null) {
                Files.createDirectories(storagePath.getParent());
            }
            String prettyJson = objectMapper.writeValueAsString(payload);
            Files.writeString(storagePath, prettyJson);
            return ResponseEntity.ok(Map.of(
                    "status", "saved",
                    "path", storagePath.toString()
            ));
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", "寫入 budget-data.json 失敗: " + e.getMessage()));
        }
    }
}
