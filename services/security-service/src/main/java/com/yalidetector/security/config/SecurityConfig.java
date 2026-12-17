package com.yalidetector.security.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;

@Configuration
@EnableWebSecurity
public class SecurityConfig {

    private final HmacServiceAuthFilter hmacServiceAuthFilter;

    public SecurityConfig(HmacServiceAuthFilter hmacServiceAuthFilter) {
        this.hmacServiceAuthFilter = hmacServiceAuthFilter;
    }

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        http
            .csrf(csrf -> csrf.disable())
            .sessionManagement(sm -> sm.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .authorizeHttpRequests(auth -> auth
                .requestMatchers("/internal/security/health").permitAll()
                .requestMatchers("/internal/security/**").hasRole("INTERNAL_SERVICE")
                .anyRequest().denyAll()
            )
            .addFilterBefore(hmacServiceAuthFilter, UsernamePasswordAuthenticationFilter.class);

        return http.build();
    }
}
