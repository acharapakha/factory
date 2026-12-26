import Testing

@testable import FactoryAPI

@Test func aPathPartCanNotEndEarly() { #expect(segment("a/b?c") == "a%2Fb%3Fc") }
